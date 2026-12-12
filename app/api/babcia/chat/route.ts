// Thin Next.js adapter. Logic lives in lib/http/handlers.ts.
export { getChat as GET, postChat as POST } from "../../../../lib/http/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
