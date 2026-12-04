import { NextResponse } from "next/server";
import { MODEL } from "@/lib/llm";
import { clientIp, liveEnabled, refundSession, takeSession } from "@/lib/guard";
import { extractText, MAX_BYTES } from "@/lib/parse";
import { prepare } from "@/lib/pipeline";
import { seal } from "@/lib/seal";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!liveEnabled()) return NextResponse.json({ error: "Live sessions are switched off on this deployment. Try the demo session instead." }, { status: 503 });
  const ip = clientIp(req);
  if (!takeSession(ip)) return NextResponse.json({ error: "This device has used today's live sessions. The demo session is still available." }, { status: 429 });

  let text = "";
  try {
    if ((req.headers.get("content-type") ?? "").includes("application/json")) {
      const body = (await req.json()) as { text?: unknown };
      text = typeof body.text === "string" ? body.text.slice(0, 600_000) : "";
      if (text.trim().length < 200) {
        refundSession(ip);
        return NextResponse.json({ error: "No readable text was found in that file. If it is a scanned PDF, upload the Word version instead." }, { status: 400 });
      }
    } else {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) { refundSession(ip); return NextResponse.json({ error: "Choose a file to upload." }, { status: 400 }); }
      if (file.size > MAX_BYTES) { refundSession(ip); return NextResponse.json({ error: "That file is over 8 MB. Upload a smaller PDF or the .docx version." }, { status: 413 }); }
      text = await extractText(file.name, await file.arrayBuffer());
    }
    const p = await prepare(text);
    return NextResponse.json({
      token: seal(p),
      title: p.title,
      passages: p.passages,
      // The points to look for stay sealed until grading.
      questions: p.questions.map(({ lookFor: _l, ...q }) => q),
      rejected: p.rejected.map((r) => ({ text: r.text, reason: r.reason, blindGuess: r.blindGuess })),
      stats: p.stats,
      model: MODEL(),
    });
  } catch (e) {
    refundSession(ip);
    console.error("[faham] session failed", e);
    const msg = e instanceof Error ? e.message : "";
    const friendly = msg.startsWith("{") || /GoogleGenerativeAI|ApiError|status/i.test(msg)
      ? "The AI service did not respond properly. Try again in a minute."
      : msg || "Could not read that document.";
    return NextResponse.json({ error: friendly }, { status: 422 });
  }
}
