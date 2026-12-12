"use client";

// Voice in the browser: record the microphone, send 16 kHz samples to our own server
// (Whisper), and play Piper speech from it. Falls back to the browser's own speech APIs
// when the local models are not installed.

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";

export type VoiceStatus = { tts: boolean; stt: "ready" | "loading" | "idle" | "error"; sttModel: string };

let statusPromise: Promise<VoiceStatus | null> | null = null;

/**
 * Asks the server (which also starts downloading/loading the models). The answer is kept
 * once the voice is ready; until then every call asks again, so the local voice takes over
 * from the browser voice as soon as its download finishes.
 */
export function voiceStatus(): Promise<VoiceStatus | null> {
  statusPromise ??= api<VoiceStatus>("/api/voice/status")
    .then((s) => {
      if (!s.tts) statusPromise = null;
      return s;
    })
    .catch(() => {
      statusPromise = null;
      return null;
    });
  return statusPromise;
}

export function useVoiceStatus() {
  const [status, setStatus] = useState<VoiceStatus | null>(null);
  useEffect(() => {
    let alive = true;
    void voiceStatus().then((s) => alive && setStatus(s));
    return () => {
      alive = false;
    };
  }, []);
  return status;
}

// ---------------------------------------------------------------- recording

const TARGET_RATE = 16_000;
const MAX_SECONDS = 28;

export type Recorder = { stop: () => Promise<Float32Array>; cancel: () => void };

/**
 * Start recording. `onLevel` gets the input loudness (0..1) about 30 times a second,
 * for the "Słucham…" bars. Stops by itself after MAX_SECONDS.
 */
export async function startRecording(onLevel: (level: number) => void, onAutoStop: () => void): Promise<Recorder> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  const wave = new Uint8Array(analyser.fftSize);
  let raf = 0;
  const tick = () => {
    analyser.getByteTimeDomainData(wave);
    let peak = 0;
    for (const v of wave) peak = Math.max(peak, Math.abs(v - 128));
    onLevel(Math.min(1, peak / 64));
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  const recorder = new MediaRecorder(stream);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start();
  const timer = window.setTimeout(onAutoStop, MAX_SECONDS * 1000);

  const cleanup = () => {
    window.clearTimeout(timer);
    cancelAnimationFrame(raf);
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  };

  return {
    stop: () =>
      new Promise<Float32Array>((resolve, reject) => {
        recorder.onstop = async () => {
          cleanup();
          try {
            resolve(await toMono16k(new Blob(chunks, { type: recorder.mimeType })));
          } catch (e) {
            reject(e);
          }
        };
        recorder.stop();
      }),
    cancel: () => {
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      cleanup();
    },
  };
}

async function toMono16k(blob: Blob): Promise<Float32Array> {
  const decodeCtx = new AudioContext();
  try {
    const decoded = await decodeCtx.decodeAudioData(await blob.arrayBuffer());
    const length = Math.ceil(decoded.duration * TARGET_RATE);
    const offline = new OfflineAudioContext(1, Math.max(1, length), TARGET_RATE);
    const src = offline.createBufferSource();
    src.buffer = decoded;
    src.connect(offline.destination);
    src.start();
    const rendered = await offline.startRendering();
    return rendered.getChannelData(0);
  } finally {
    void decodeCtx.close();
  }
}

export async function transcribe(samples: Float32Array): Promise<string> {
  const res = await fetch("/api/voice/stt", {
    method: "POST",
    headers: { "content-type": "application/octet-stream" },
    body: new Blob([samples.buffer as ArrayBuffer]),
    credentials: "same-origin",
  });
  const data = (await res.json().catch(() => ({}))) as { text?: string; error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? "Nie udało się rozpoznać mowy.");
  return data.text ?? "";
}

// ---------------------------------------------------------------- speaking

/**
 * One voice at a time on the page: `speak(id, text)` starts reading, calling it again with
 * the same id stops. Uses the local Piper voice, or the browser voice as a fallback.
 */
export function useSpeaker() {
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement | null>(null);
  const url = useRef<string | null>(null);
  const token = useRef(0);

  const stop = useCallback(() => {
    token.current++;
    audio.current?.pause();
    audio.current = null;
    if (url.current) URL.revokeObjectURL(url.current);
    url.current = null;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeakingId(null);
    setLoadingId(null);
  }, []);

  useEffect(() => stop, [stop]);

  const speak = useCallback(
    async (id: string, text: string) => {
      if (speakingId === id || loadingId === id) {
        stop();
        return;
      }
      stop();
      const my = ++token.current;
      const status = await voiceStatus();
      if (status?.tts) {
        setLoadingId(id);
        try {
          const res = await fetch("/api/voice/tts", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ text }),
            credentials: "same-origin",
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          if (my !== token.current) return;
          url.current = URL.createObjectURL(blob);
          const el = new Audio(url.current);
          audio.current = el;
          el.onended = () => my === token.current && stop();
          setLoadingId(null);
          setSpeakingId(id);
          await el.play();
          return;
        } catch {
          if (my !== token.current) return;
          setLoadingId(null);
        }
      }
      // Fallback: the browser's own voice.
      if (!("speechSynthesis" in window)) return;
      const u = new SpeechSynthesisUtterance(text);
      u.lang = "pl-PL";
      u.rate = 0.92;
      const voice = window.speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith("pl"));
      if (voice) u.voice = voice;
      u.onend = () => my === token.current && setSpeakingId(null);
      setSpeakingId(id);
      window.speechSynthesis.speak(u);
    },
    [loadingId, speakingId, stop],
  );

  return { speak, stop, speakingId, loadingId };
}
