"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Recorder, type Recording } from "@/components/Recorder";
import { Report, type ReportData } from "@/components/Report";
import type { Passage } from "@/lib/passages";
import { extractInBrowser } from "@/lib/extract-client";
import { KIND_LABEL, type Answer, type QuestionKind } from "@/lib/types";

type PublicQuestion = { id: string; kind: QuestionKind; passageId: string; text: string };
type Prepared = {
  token: string;
  title: string;
  passages: Passage[];
  questions: PublicQuestion[];
  rejected: { text: string; reason: string }[];
  stats: { passagesTotal: number; candidates: number; rejected: number; guessableUsed?: number };
};
type Stage = "upload" | "preparing" | "consent" | "asking" | "grading" | "done";

/** Read a response as JSON, turning platform errors (plain text or HTML) into clear messages. */
async function readJson<T>(res: Response): Promise<T> {
  const raw = await res.text();
  let json: { error?: string } | null = null;
  try { json = JSON.parse(raw); } catch { /* not JSON */ }
  if (res.ok && json) return json as T;
  if (json?.error) throw new Error(json.error);
  if (res.status === 413) throw new Error("That file is too large to send. Upload the Word version, or a PDF without large images.");
  if (res.status === 504) throw new Error("The AI service took too long to answer. Try again in a minute.");
  throw new Error(`Something went wrong (error ${res.status}). Try again in a minute.`);
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return readJson<T>(res);
}

type Heard = { heard: { transcript: string; gloss: string; languages: string[] }; followUp: { text: string; reason: string } | null };

export default function Viva() {
  const [live, setLive] = useState<boolean | null>(null);
  const [stage, setStage] = useState<Stage>("upload");
  const [error, setError] = useState("");
  const [prep, setPrep] = useState<Prepared | null>(null);
  const [consent, setConsent] = useState(false);
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [pendingFollow, setPendingFollow] = useState<{ text: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const [typeStart, setTypeStart] = useState(0);
  const [report, setReport] = useState<ReportData | null>(null);
  const [over, setOver] = useState(false);
  const [showFull, setShowFull] = useState(false);
  const [opened, setOpened] = useState(false);

  useEffect(() => { fetch("/api/status").then((r) => r.json()).then((s) => setLive(s.live)).catch(() => setLive(false)); }, []);

  async function upload(file: File) {
    setError("");
    if (file.size > 60 * 1024 * 1024) {
      setError("That file is over 60 MB. Upload the Word version or a smaller PDF.");
      return;
    }
    setStage("preparing");
    try {
      let text: string;
      try {
        text = await extractInBrowser(file);
      } catch (e) {
        throw new Error(e instanceof Error && e.message.startsWith("Upload a") ? e.message : "This file could not be read. If it is a scanned PDF, upload the Word version instead.");
      }
      if (text.trim().length < 200) throw new Error("No readable text was found in that file. If it is a scanned PDF, upload the Word version instead.");
      setPrep(await post<Prepared>("/api/session", { name: file.name, text }));
      setStage("consent");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
      setStage("upload");
    }
  }

  const q = prep?.questions[i];
  const passage = prep?.passages.find((p) => p.id === q?.passageId);

  async function submit(input: Recording | { typed: string; seconds: number }) {
    if (!prep || !q) return;
    setBusy(true);
    setError("");
    const isVoice = "audioBase64" in input;
    try {
      const r = await post<Heard>("/api/listen", {
        token: prep.token,
        questionId: q.id,
        followUpText: pendingFollow?.text,
        ...(isVoice ? { audioBase64: input.audioBase64, mimeType: input.mimeType } : { typed: input.typed }),
      });
      if (pendingFollow) {
        setAnswers((as) => as.map((a) => a.questionId === q.id ? { ...a, followUp: { ...pendingFollow, transcript: r.heard.transcript, gloss: r.heard.gloss } } : a));
        setPendingFollow(null);
        next();
      } else {
        const a: Answer = { questionId: q.id, mode: isVoice ? "voice" : "typed", transcript: r.heard.transcript, gloss: r.heard.gloss, languages: r.heard.languages, seconds: input.seconds, passageOpened: opened };
        setAnswers((as) => [...as.filter((x) => x.questionId !== q.id), a]);
        if (r.followUp) setPendingFollow(r.followUp);
        else next();
      }
      setTyped("");
      setTyping(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That answer did not go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function next() {
    if (!prep) return;
    setShowFull(false);
    setOpened(false);
    if (i + 1 < prep.questions.length) setI(i + 1);
    else setStage("grading");
  }

  useEffect(() => {
    if (stage !== "grading" || !prep) return;
    post<ReportData>("/api/grade", { token: prep.token, answers })
      .then((r) => { setReport(r); setStage("done"); })
      .catch((e) => { setError(e.message); });
  }, [stage, prep, answers]);

  if (stage === "done" && report) return <Report data={report} download />;

  return (
    <main style={{ paddingBottom: 64 }}>
      {error && <p className="error" role="alert">{error}</p>}

      {stage === "upload" && (
        <section className="stack" style={{ maxWidth: 680, padding: "24px 0" }}>
          <h1 style={{ fontSize: "2.2rem", maxWidth: "20ch" }}>Upload the work to be discussed</h1>
          <p>Faham reads it, writes five questions about specific passages, and checks that none of them can be answered without reading it. Nothing is stored after the session.</p>
          {live === false ? (
            <p className="error">Live sessions are switched off on this deployment to protect the API budget. <Link href="/demo">Open the sample report</Link> to see a finished viva.</p>
          ) : (
            <label
              className={`drop${over ? " over" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) upload(f); }}
            >
              <b>Drop a PDF, Word or text file here</b>
              <span className="muted" style={{ display: "block", marginTop: 6 }}>or click to choose one</span>
              <input type="file" accept=".pdf,.docx,.txt,.md" style={{ position: "absolute", opacity: 0, width: 1, height: 1 }} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
            </label>
          )}
        </section>
      )}

      {stage === "preparing" && (
        <section className="stack" style={{ maxWidth: 680, padding: "48px 0" }} aria-live="polite">
          <h2>Reading the document</h2>
          <p className="muted">Writing questions, then trying to answer each one without the document and throwing out the ones that can be. This can take one to two minutes.</p>
        </section>
      )}

      {stage === "consent" && prep && (
        <section className="stack" style={{ maxWidth: 680, padding: "24px 0" }}>
          <h1 style={{ fontSize: "2.2rem", maxWidth: "22ch" }}>{prep.title}</h1>
          <p>Five questions, about one minute each. Answer in whatever language you think in: English, Malay, Mandarin or a mix. You can type instead of speaking at any point.</p>
          <p className="small muted">Faham wrote {prep.stats.candidates} draft questions and set aside {prep.stats.rejected} that could be answered without reading your work or that assumed something your work does not say.</p>
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>I agree to my answers being recorded and sent to Google’s Gemini API to be transcribed and scored. Faham keeps nothing after this session; the transcript only appears in this report.</span>
          </label>
          <p><button className="btn" disabled={!consent} onClick={() => setStage("asking")}>Begin the viva</button></p>
        </section>
      )}

      {stage === "asking" && prep && q && passage && (
        <section className="viva">
          <div>
            <div className="sheet" aria-label={`Passage ${passage.id} from your work`}>
              <span className="pid" style={{ top: 30 }}>{passage.id}</span>
              <p className="doc" id="passage-text">
                {showFull ? <mark>{passage.text}</mark> : <><mark>{passage.text.split(/\s+/).slice(0, 28).join(" ")}</mark>…</>}
              </p>
            </div>
            <p className="small muted" style={{ marginTop: 10, display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
              <span>From your submission. The question is about this part.</span>
              <button
                className="btn ghost"
                style={{ padding: "6px 10px", fontSize: ".9rem" }}
                aria-expanded={showFull}
                aria-controls="passage-text"
                onClick={() => { setShowFull((v) => !v); setOpened(true); }}
              >
                {showFull ? "Show less" : "Show the full passage"}
              </button>
            </p>
            <p className="small muted" style={{ marginTop: 0 }}>Opening it is fine. The report notes whether you did, so your lecturer has the context.</p>
          </div>
          <div>
            <div className="progress" aria-label={`Question ${i + 1} of ${prep.questions.length}`}>
              {prep.questions.map((x, k) => <span key={x.id} className={k < i ? "done" : k === i ? "now" : ""} />)}
            </div>
            <p className="kind" style={{ margin: 0 }}>{pendingFollow ? "One follow-up" : `Question ${i + 1} of ${prep.questions.length}: ${KIND_LABEL[q.kind].toLowerCase()}`}</p>
            <p className="question">{pendingFollow ? pendingFollow.text : q.text}</p>

            {busy ? (
              <p aria-live="polite">Listening to your answer…</p>
            ) : typing ? (
              <div className="stack">
                <label htmlFor="typed" className="small">Type your answer. Pasting is turned off so the answer is yours.</label>
                <textarea id="typed" value={typed} maxLength={3000} onChange={(e) => setTyped(e.target.value)} onPaste={(e) => e.preventDefault()} autoFocus />
                <p style={{ display: "flex", gap: 12 }}>
                  <button className="btn" disabled={typed.trim().length < 3} onClick={() => submit({ typed, seconds: Math.round((Date.now() - typeStart) / 1000) })}>Send answer</button>
                  <button className="btn ghost" onClick={() => setTyping(false)}>Speak instead</button>
                </p>
              </div>
            ) : (
              <div className="stack">
                <Recorder onDone={(r) => submit(r)} />
                <p className="small"><button className="btn ghost" style={{ padding: "8px 12px" }} onClick={() => { setTyping(true); setTypeStart(Date.now()); }}>Type instead</button></p>
              </div>
            )}
          </div>
        </section>
      )}

      {stage === "grading" && (
        <section style={{ maxWidth: 680, padding: "48px 0" }} aria-live="polite">
          <h2>Comparing your answers with your work</h2>
          <p className="muted">Each answer is scored against the passage it came from. Quotes the grader cites are checked against the source before you see them.</p>
          {error && <p><button className="btn" onClick={() => { setError(""); setStage("asking"); setTimeout(() => setStage("grading"), 0); }}>Try grading again</button></p>}
        </section>
      )}
    </main>
  );
}
