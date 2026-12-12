// Thin Next.js adapter. Logic lives in lib/http/handlers.ts.
export { postAccountMode as POST } from "../../../../lib/http/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
