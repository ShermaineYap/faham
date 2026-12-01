import { NextResponse } from "next/server";
import { liveEnabled, LIVE_SESSIONS_PER_DAY } from "@/lib/guard";

export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ live: liveEnabled(), perDay: LIVE_SESSIONS_PER_DAY });
}
