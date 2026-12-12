// Speech models in their own thread. Loading the native addons and running Piper are
// synchronous and take seconds, so they must never run on the server's event loop.
// Messages in: {id, op: "warm" | "tts" | "stt", ...}; out: {id, ok, result | error}.
// Jobs run one at a time, so two requests do not fight for the cores.

import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { parentPort, workerData } from "node:worker_threads";

const { piperDir, piperModel, hfCache, sttModel, allowRemote } = workerData;
const require = createRequire(path.join(workerData.root, "package.json"));

let tts;
let asr;

function getTts() {
  if (!tts) {
    const sherpa = require("sherpa-onnx-node");
    tts = new sherpa.OfflineTts({
      model: {
        vits: { model: piperModel, tokens: path.join(piperDir, "tokens.txt"), dataDir: path.join(piperDir, "espeak-ng-data") },
        numThreads: 2,
        provider: "cpu",
      },
      maxNumSentences: 1,
    });
  }
  return tts;
}

function getAsr() {
  asr ??= (async () => {
    const tf = require("@huggingface/transformers");
    tf.env.cacheDir = hfCache;
    tf.env.allowRemoteModels = allowRemote;
    return tf.pipeline("automatic-speech-recognition", sttModel, {
      dtype: { encoder_model: "q8", decoder_model_merged: "q8" },
      device: "cpu",
    });
  })().catch((err) => {
    asr = undefined;
    throw err;
  });
  return asr;
}

const jobs = {
  async warm({ what }) {
    const ready = {};
    if (what.includes("tts") && existsSync(piperModel)) {
      getTts();
      ready.tts = true;
    }
    if (what.includes("stt")) {
      await getAsr();
      ready.stt = true;
    }
    return ready;
  },
  async tts({ text, speed }) {
    const audio = getTts().generate({ text, sid: 0, speed });
    // Copy out of the addon's memory so the buffer can be transferred.
    return { samples: Float32Array.from(audio.samples), sampleRate: audio.sampleRate };
  },
  async stt({ samples }) {
    const out = await (await getAsr())(samples, { language: "polish", task: "transcribe" });
    const text = Array.isArray(out) ? out.map((o) => o.text).join(" ") : out.text;
    return { text: text.replace(/\s+/g, " ").trim() };
  },
};

let queue = Promise.resolve();
parentPort.on("message", (msg) => {
  queue = queue.then(async () => {
    try {
      const result = await jobs[msg.op](msg);
      const transfer = result?.samples ? [result.samples.buffer] : [];
      parentPort.postMessage({ id: msg.id, ok: true, result }, transfer);
    } catch (err) {
      parentPort.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
});
