import { NextResponse } from "next/server";
import { clientIp, liveEnabled, takeSession } from "@/lib/guard";
import { extractText, MAX_BYTES } from "@/lib/parse";
import { prepare } from "@/lib/pipeline";
import { seal } from "@/lib/seal";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  if (!liveEnabled()) return NextResponse.json({ error: "Live sessions are switched off on this deployment. Try the demo session instead." }, { status: 503 });
  if (!takeSession(clientIp(req))) return NextResponse.json({ error: "This device has used today's live sessions. The demo session is still available." }, { status: 429 });

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "That file is over 8 MB. Upload a smaller PDF or the .docx version." }, { status: 413 });

  try {
    const text = await extractText(file.name, await file.arrayBuffer());
    const p = await prepare(text);
    return NextResponse.json({
      token: seal(p),
      title: p.title,
      passages: p.passages,
      // The points to look for stay sealed until grading.
      questions: p.questions.map(({ lookFor: _l, ...q }) => q),
      rejected: p.rejected.map((r) => ({ text: r.text, reason: r.reason })),
      stats: p.stats,
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read that document." }, { status: 422 });
  }
}
