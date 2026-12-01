import { NextResponse } from "next/server";
import { z } from "zod";
import { liveEnabled } from "@/lib/guard";
import { hear, type Prepared } from "@/lib/pipeline";
import { unseal } from "@/lib/seal";

export const runtime = "nodejs";
export const maxDuration = 300;

const Body = z.object({
  token: z.string(),
  questionId: z.string(),
  followUpText: z.string().optional(),
  audioBase64: z.string().max(4_000_000).optional(),
  mimeType: z.string().optional(),
  typed: z.string().max(3000).optional(),
});

export async function POST(req: Request) {
  if (!liveEnabled()) return NextResponse.json({ error: "Live sessions are switched off." }, { status: 503 });
  const parsed = Body.safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "The answer could not be sent. Try again." }, { status: 400 });
  const b = parsed.data;
  let p: Prepared;
  try {
    p = unseal<Prepared>(b.token);
  } catch {
    return NextResponse.json({ error: "This session has expired. Start a new one." }, { status: 400 });
  }
  const q = p.questions.find((x) => x.id === b.questionId);
  if (!q) return NextResponse.json({ error: "Unknown question." }, { status: 400 });
  const passage = p.passages.find((x) => x.id === q.passageId)?.text ?? "";
  const asked = b.followUpText ? { ...q, text: b.followUpText } : q;
  try {
    const r = await hear(asked, passage, b, !b.followUpText);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Listening failed." }, { status: 502 });
  }
}
