// Downloads the local speech models into ./models (gitignored):
// - Piper Polish voice "gosia" (text to speech, ~65 MB), packaged for sherpa-onnx;
// - Whisper (speech to text) through transformers.js, then runs it once to check it works.
// Usage: npm run models     (WNUSIO_STT_MODEL=onnx-community/whisper-base for a faster, smaller model)

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const MODELS = process.env.WNUSIO_MODELS_DIR || path.join(process.cwd(), "models");
const PIPER = "vits-piper-pl_PL-gosia-medium";
const PIPER_URL = `https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/${PIPER}.tar.bz2`;
const STT_MODEL = process.env.WNUSIO_STT_MODEL || "onnx-community/whisper-small";

mkdirSync(MODELS, { recursive: true });

if (existsSync(path.join(MODELS, PIPER, "pl_PL-gosia-medium.onnx"))) {
  console.log(`✓ Piper (${PIPER}) już jest`);
} else {
  console.log(`↓ Pobieram głos Piper: ${PIPER_URL}`);
  const archive = path.join(MODELS, `${PIPER}.tar.bz2`);
  const res = await fetch(PIPER_URL);
  if (!res.ok) throw new Error(`Pobieranie nie powiodło się: HTTP ${res.status}`);
  const { writeFile } = await import("node:fs/promises");
  await writeFile(archive, Buffer.from(await res.arrayBuffer()));
  execFileSync("tar", ["xjf", archive, "-C", MODELS], { stdio: "inherit" });
  rmSync(archive);
  console.log("✓ Piper rozpakowany");
}

console.log(`↓ Whisper: ${STT_MODEL} (pierwsze uruchomienie pobiera model)`);
const tf = require("@huggingface/transformers");
tf.env.cacheDir = path.join(MODELS, "hf");
const asr = await tf.pipeline("automatic-speech-recognition", STT_MODEL, {
  dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
  device: "cpu",
});
await asr(new Float32Array(16000), { language: "polish", task: "transcribe" });
console.log("✓ Whisper gotowy");

const sherpa = require("sherpa-onnx-node");
const dir = path.join(MODELS, PIPER);
const tts = new sherpa.OfflineTts({
  model: { vits: { model: path.join(dir, "pl_PL-gosia-medium.onnx"), tokens: path.join(dir, "tokens.txt"), dataDir: path.join(dir, "espeak-ng-data") }, numThreads: 2, provider: "cpu" },
  maxNumSentences: 1,
});
const audio = tts.generate({ text: "Dzień dobry, tu Wnusio.", sid: 0, speed: 1 });
console.log(`✓ Piper gotowy (${(audio.samples.length / audio.sampleRate).toFixed(1)} s próbki)`);
