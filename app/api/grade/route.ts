import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { z } from "zod";
import { liveEnabled } from "@/lib/guard";
import { gradeAll, type Prepared } from "@/lib/pipeline";
import { unseal } from "@/lib/seal";

export const runtime = "nodejs";
export const maxDuration = 300;

const AnswerZ = z.object({
  questionId: z.string(),
  mode: z.enum(["voice", "typed"]),
  transcript: z.string(),
  gloss: z.string(),
  languages: z.array(z.string()),
  seconds: z.number(),
  passageOpened: z.boolean().optional(),
  followUp: z.object({ text: z.string(), reason: z.string(), transcript: z.string(), gloss: z.string() }).optional(),
});

export async function POST(req: Request) {
  if (!liveEnabled()) return NextResponse.json({ error: "Live sessions are switched off." }, { status: 503 });
  const parsed = z.object({ token: z.string(), answers: z.array(AnswerZ).max(5) }).safeParse(await req.json());
  if (!parsed.success) return NextResponse.json({ error: "The answers could not be sent. Try again." }, { status: 400 });
  let p: Prepared;
  try {
    p = unseal<Prepared>(parsed.data.token);
  } catch {
    return NextResponse.json({ error: "This session has expired. Start a new one." }, { status: 400 });
  }
  try {
    const { grades, summary } = await gradeAll(p, parsed.data.answers);
    return NextResponse.json({ title: p.title, passages: p.passages, questions: p.questions, rejected: p.rejected, answers: parsed.data.answers, grades, summary, model: MODEL() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Grading failed." }, { status: 502 });
  }
}
