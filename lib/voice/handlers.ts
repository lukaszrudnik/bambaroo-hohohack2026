// HTTP handlers for the local speech models. Only the owner's session (the grandma view)
// may use them: they are CPU-heavy and should not be an open endpoint.

import { authorize, error, json } from "../http/util";
import { STT_MAX_SECONDS, STT_MODEL, STT_SAMPLE_RATE, sttStatus, synthesize, transcribe, ttsAvailable, ttsStatus, TTS_MAX_CHARS, warmUp } from "./engine";

/** GET /api/voice/status - what is available; also starts loading the models. */
export async function getVoiceStatus(): Promise<Response> {
  warmUp();
  return json({ tts: ttsAvailable(), ttsStatus: ttsStatus(), stt: sttStatus(), sttModel: STT_MODEL });
}

/** POST /api/voice/tts {text} -> audio/wav */
export async function postTts(req: Request): Promise<Response> {
  const auth = authorize(req, "chat");
  if (auth instanceof Response) return auth;
  if (!ttsAvailable()) return error(503, "Głos jeszcze się pobiera. Spróbuj za chwilę.");
  let text = "";
  try {
    text = String((await req.json())?.text ?? "").trim();
  } catch {
    return error(400, "Niepoprawny JSON.");
  }
  if (!text) return error(400, "Brak tekstu.");
  if (text.length > TTS_MAX_CHARS) text = text.slice(0, TTS_MAX_CHARS);
  try {
    const wav = await synthesize(text);
    return new Response(new Uint8Array(wav), {
      headers: { "content-type": "audio/wav", "cache-control": "no-store", "content-length": String(wav.length) },
    });
  } catch (e) {
    console.error(e);
    return error(500, "Nie udało się przeczytać tekstu.");
  }
}

/** POST /api/voice/stt, body: raw little-endian Float32 PCM, 16 kHz mono -> {text} */
export async function postStt(req: Request): Promise<Response> {
  const auth = authorize(req, "chat");
  if (auth instanceof Response) return auth;
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 4 * STT_SAMPLE_RATE * 0.3) return error(400, "Nagranie jest za krótkie.");
  if (bytes.length > 4 * STT_SAMPLE_RATE * STT_MAX_SECONDS) return error(413, `Nagranie może mieć najwyżej ${STT_MAX_SECONDS} sekund.`);
  if (bytes.length % 4 !== 0) return error(400, "Niepoprawny format nagrania.");
  const samples = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.length / 4);
  try {
    return json({ text: await transcribe(samples) });
  } catch (e) {
    console.error(e);
    return error(503, "Rozpoznawanie mowy jest niedostępne.");
  }
}
