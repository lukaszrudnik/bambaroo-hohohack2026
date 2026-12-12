// Thin Next.js adapter. Logic lives in lib/http/handlers.ts.
export { getBankReports as GET } from "../../../../lib/http/handlers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
