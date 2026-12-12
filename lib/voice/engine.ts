// Local speech models, no cloud: Piper (Polish voice "gosia") for text-to-speech through
// sherpa-onnx, Whisper for speech-to-text through transformers.js (ONNX Runtime).
// Both are loaded lazily, once per server process, and the audio never leaves the server.
//
// Model files live in ./models (gitignored). Both download themselves the first time the
// grandma view opens (GET /api/voice/status); `npm run models` does the same ahead of time.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

// The speech packages ship native addons and must stay outside the bundle. Resolving them
// at run time from the project root (with names the bundler cannot trace) keeps Next.js
// from trying to pack them, without touching next.config.ts.
const SHERPA = ["sherpa-onnx", "node"].join("-");
const TRANSFORMERS = ["@huggingface", "transformers"].join("/");
function nodeRequire(name: string): unknown {
  const { createRequire } = process.getBuiltinModule("node:module");
  return createRequire(path.join(process.cwd(), "package.json"))(name);
}

export const MODELS_DIR = process.env.WNUSIO_MODELS_DIR?.trim() || path.join(process.cwd(), "models");
export const PIPER_DIR = path.join(MODELS_DIR, "vits-piper-pl_PL-gosia-medium");
const PIPER_MODEL = path.join(PIPER_DIR, "pl_PL-gosia-medium.onnx");
const PIPER_URL =
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pl_PL-gosia-medium.tar.bz2";
export const STT_MODEL = process.env.WNUSIO_STT_MODEL?.trim() || "onnx-community/whisper-small";

export const STT_SAMPLE_RATE = 16_000;
export const STT_MAX_SECONDS = 30;
export const TTS_MAX_CHARS = 1_500;

type SherpaTts = {
  generate(input: { text: string; sid: number; speed: number }): { samples: Float32Array; sampleRate: number };
};
type Asr = (audio: Float32Array, options: Record<string, unknown>) => Promise<{ text: string } | { text: string }[]>;

type VoiceState = {
  tts?: SherpaTts;
  ttsDownload?: Promise<void>;
  ttsError?: string;
  asr?: Promise<Asr>;
  asrReady: boolean;
  asrError?: string;
  queue: Promise<unknown>;
};

const KEY = "__wnusio_voice__";
function state(): VoiceState {
  const g = globalThis as typeof globalThis & { [KEY]?: VoiceState };
  g[KEY] ??= { asrReady: false, queue: Promise.resolve() };
  return g[KEY];
}

/** Run CPU-heavy model calls one at a time, so two requests do not fight for the cores. */
function serial<T>(job: () => Promise<T> | T): Promise<T> {
  const s = state();
  const run = s.queue.then(job, job);
  s.queue = run.catch(() => undefined);
  return run;
}

// ---------------------------------------------------------------- text to speech

export function ttsAvailable(): boolean {
  return existsSync(PIPER_MODEL);
}

export function ttsStatus(): "ready" | "loading" | "error" {
  if (ttsAvailable()) return "ready";
  return state().ttsError ? "error" : "loading";
}

/** Download and unpack the Piper voice once; a partial download never lands in PIPER_DIR. */
function downloadPiper(): Promise<void> {
  const s = state();
  if (ttsAvailable() || process.env.WNUSIO_OFFLINE === "true") return Promise.resolve();
  s.ttsDownload ??= (async () => {
    s.ttsError = undefined;
    await mkdir(MODELS_DIR, { recursive: true });
    const tmp = await mkdtemp(path.join(MODELS_DIR, ".piper-"));
    try {
      const res = await fetch(PIPER_URL);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${PIPER_URL}`);
      const archive = path.join(tmp, "voice.tar.bz2");
      await writeFile(archive, Buffer.from(await res.arrayBuffer()));
      await promisify(execFile)("tar", ["xjf", archive, "-C", tmp]);
      if (!existsSync(PIPER_MODEL)) await rename(path.join(tmp, path.basename(PIPER_DIR)), PIPER_DIR);
      console.log(`[voice] Piper voice downloaded to ${PIPER_DIR}`);
    } finally {
      await rm(tmp, { recursive: true, force: true });
    }
  })().catch((err: unknown) => {
    s.ttsError = err instanceof Error ? err.message : String(err);
    s.ttsDownload = undefined;
    console.error("[voice] Piper download failed:", s.ttsError);
  });
  return s.ttsDownload;
}

function getTts(): SherpaTts {
  const s = state();
  if (!s.tts) {
    const sherpa = nodeRequire(SHERPA) as { OfflineTts: new (config: unknown) => SherpaTts };
    s.tts = new sherpa.OfflineTts({
      model: {
        vits: {
          model: PIPER_MODEL,
          tokens: path.join(PIPER_DIR, "tokens.txt"),
          dataDir: path.join(PIPER_DIR, "espeak-ng-data"),
        },
        numThreads: 2,
        provider: "cpu",
      },
      maxNumSentences: 1,
    });
  }
  return s.tts;
}

/** Text to a 16-bit mono WAV. */
export function synthesize(text: string, speed = 0.95): Promise<Buffer> {
  return serial(() => {
    const audio = getTts().generate({ text: prepareForSpeech(text), sid: 0, speed });
    return toWav(audio.samples, audio.sampleRate);
  });
}

/** Read links and addresses in a way that sounds sensible. */
function prepareForSpeech(text: string): string {
  return text
    .replace(/https?:\/\//gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TTS_MAX_CHARS);
}

function toWav(samples: Float32Array, sampleRate: number): Buffer {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0);
  buf.writeUInt32LE(36 + samples.length * 2, 4);
  buf.write("WAVE", 8);
  buf.write("fmt ", 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(samples.length * 2, 40);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(v < 0 ? v * 0x8000 : v * 0x7fff), 44 + i * 2);
  }
  return buf;
}

// ---------------------------------------------------------------- speech to text

export function sttStatus(): "ready" | "loading" | "idle" | "error" {
  const s = state();
  if (s.asrError) return "error";
  if (s.asrReady) return "ready";
  return s.asr ? "loading" : "idle";
}

function getAsr(): Promise<Asr> {
  const s = state();
  if (!s.asr) {
    s.asrError = undefined;
    s.asr = (async () => {
      const tf = nodeRequire(TRANSFORMERS) as {
        env: { cacheDir: string; allowRemoteModels: boolean };
        pipeline: (task: string, model: string, options: Record<string, unknown>) => Promise<Asr>;
      };
      tf.env.cacheDir = path.join(MODELS_DIR, "hf");
      tf.env.allowRemoteModels = process.env.WNUSIO_OFFLINE !== "true";
      const asr = await tf.pipeline("automatic-speech-recognition", STT_MODEL, {
        dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
        device: "cpu",
      });
      s.asrReady = true;
      return asr;
    })().catch((err: unknown) => {
      s.asr = undefined;
      s.asrError = err instanceof Error ? err.message : String(err);
      throw err;
    });
  }
  return s.asr;
}

/** Start loading both models in the background (called when the grandma view opens). */
export function warmUp(): void {
  void downloadPiper().then(() => {
    if (!ttsAvailable()) return;
    try {
      getTts();
    } catch {
      /* reported on use */
    }
  });
  void getAsr().catch(() => undefined);
}

/** 16 kHz mono float samples to Polish text. */
export async function transcribe(samples: Float32Array): Promise<string> {
  const asr = await getAsr();
  return serial(async () => {
    const out = await asr(samples, { language: "polish", task: "transcribe" });
    const text = Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text;
    return text.replace(/\s+/g, " ").trim();
  });
}
