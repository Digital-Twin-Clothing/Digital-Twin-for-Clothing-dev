import { NextResponse } from "next/server";
import { getBuildInfo } from "@/lib/build-info";

// Always computed per request: the deploy pipeline reads the commit from here to confirm
// that the new version is the one serving traffic.
export const dynamic = "force-dynamic";

export function GET() {
  const { commitSha, environment } = getBuildInfo();
  return NextResponse.json({ status: "ok", commit: commitSha, environment }, { headers: { "Cache-Control": "no-store" } });
}
