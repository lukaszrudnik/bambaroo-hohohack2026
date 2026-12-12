// Thin Next.js adapter. Logic lives in lib/voice/handlers.ts.
export { getVoiceStatus as GET } from "../../../../lib/voice/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
