// Thin Next.js adapter. Logic lives in lib/http/handlers.ts.
export { getInbox as GET } from "../../../../lib/http/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
