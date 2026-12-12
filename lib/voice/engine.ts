// Local speech models, no cloud: Piper (Polish voice "gosia") for text-to-speech through
// sherpa-onnx, Whisper for speech-to-text through transformers.js (ONNX Runtime).
// The audio never leaves the server.
//
// The models run in a worker thread (lib/voice/worker.mjs): loading them and running Piper
// are synchronous and would otherwise stall every other request for seconds.
//
// Model files live in ./models (gitignored). Both download themselves the first time the
// grandma view opens (GET /api/voice/status); `npm run models` does the same ahead of time.

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { Worker } from "node:worker_threads";

const ROOT = process.cwd();
export const MODELS_DIR = process.env.WNUSIO_MODELS_DIR?.trim() || path.join(ROOT, "models");
export const PIPER_DIR = path.join(MODELS_DIR, "vits-piper-pl_PL-gosia-medium");
const PIPER_MODEL = path.join(PIPER_DIR, "pl_PL-gosia-medium.onnx");
const PIPER_URL =
  "https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/vits-piper-pl_PL-gosia-medium.tar.bz2";
export const STT_MODEL = process.env.WNUSIO_STT_MODEL?.trim() || "onnx-community/whisper-small";
// Resolved at run time from the project root, so the bundler leaves it (and the native
// addons it loads) alone, without touching next.config.ts.
const WORKER_FILE = path.join(ROOT, "lib", "voice", "worker.mjs");

export const STT_SAMPLE_RATE = 16_000;
export const STT_MAX_SECONDS = 30;
export const TTS_MAX_CHARS = 1_500;

type Job =
  | { op: "warm"; what: ("tts" | "stt")[] }
  | { op: "tts"; text: string; speed: number }
  | { op: "stt"; samples: Float32Array };
type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };

type VoiceState = {
  worker?: Worker;
  pending: Map<number, Pending>;
  nextId: number;
  ttsDownload?: Promise<void>;
  ttsError?: string;
  ttsWarm?: Promise<unknown>;
  asrWarm?: Promise<unknown>;
  asrReady: boolean;
  asrError?: string;
};

const KEY = "__wnusio_voice__";
function state(): VoiceState {
  const g = globalThis as typeof globalThis & { [KEY]?: VoiceState };
  g[KEY] ??= { pending: new Map(), nextId: 1, asrReady: false };
  return g[KEY];
}

function worker(): Worker {
  const s = state();
  if (!s.worker) {
    const w = new Worker(WORKER_FILE, {
      workerData: {
        root: ROOT,
        piperDir: PIPER_DIR,
        piperModel: PIPER_MODEL,
        hfCache: path.join(MODELS_DIR, "hf"),
        sttModel: STT_MODEL,
        allowRemote: process.env.WNUSIO_OFFLINE !== "true",
      },
    });
    w.on("message", (msg: { id: number; ok: boolean; result?: unknown; error?: string }) => {
      const p = s.pending.get(msg.id);
      if (!p) return;
      s.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error));
    });
    const fail = (err: Error) => {
      if (s.worker !== w) return;
      for (const p of s.pending.values()) p.reject(err);
      s.pending.clear();
      s.worker = undefined;
      s.ttsWarm = undefined;
      s.asrWarm = undefined;
      s.asrReady = false;
    };
    w.on("error", fail);
    w.on("exit", (code) => fail(new Error(`voice worker exited (${code})`)));
    // Idle, the worker does not keep the process alive.
    w.unref();
    s.worker = w;
  }
  return s.worker;
}

function call<T>(job: Job): Promise<T> {
  const s = state();
  const id = s.nextId++;
  return new Promise<T>((resolve, reject) => {
    s.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    const transfer = job.op === "stt" ? [job.samples.buffer as ArrayBuffer] : [];
    worker().postMessage({ id, ...job }, transfer);
  });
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

/** Text to a 16-bit mono WAV. */
export async function synthesize(text: string, speed = 0.95): Promise<Buffer> {
  const audio = await call<{ samples: Float32Array; sampleRate: number }>({ op: "tts", text: prepareForSpeech(text), speed });
  return toWav(audio.samples, audio.sampleRate);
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
  return s.asrWarm ? "loading" : "idle";
}

/** Start downloading and loading both models in the background; returns at once. */
export function warmUp(): void {
  const s = state();
  if (!s.ttsWarm) {
    s.ttsWarm = downloadPiper()
      .then(() => (ttsAvailable() ? call({ op: "warm", what: ["tts"] }) : undefined))
      .catch(() => {
        s.ttsWarm = undefined;
      });
  }
  if (!s.asrWarm) {
    s.asrError = undefined;
    s.asrWarm = call({ op: "warm", what: ["stt"] }).then(
      () => {
        s.asrReady = true;
      },
      (err: Error) => {
        s.asrWarm = undefined;
        s.asrError = err.message;
      },
    );
  }
}

/** 16 kHz mono float samples to Polish text. */
export async function transcribe(samples: Float32Array): Promise<string> {
  // A copy: the buffer is handed over to the worker thread.
  const { text } = await call<{ text: string }>({ op: "stt", samples: samples.slice() });
  return text;
}
