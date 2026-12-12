// Thin Next.js adapter. Logic lives in lib/voice/handlers.ts.
export { postTts as POST } from "../../../../lib/voice/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
