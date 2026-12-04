"use client";
import { answerTotal, MAX_PER_ANSWER, type Summary } from "@/lib/report";
import { CRITERION_LABEL, KIND_LABEL, type Answer, type Criterion, type Grade, type Question } from "@/lib/types";
import type { Passage } from "@/lib/passages";

export type ReportData = {
  title: string;
  passages: Passage[];
  questions: Question[];
  rejected: { text: string; reason: string; blindGuess?: string }[];
  answers: Answer[];
  grades: Grade[];
  summary: Summary;
};

const BAND: Record<Summary["band"], string> = {
  strong: "Answers engage closely with the work",
  mixed: "Some answers engage, some stay general",
  weak: "Answers mostly stay general",
  incomplete: "Not enough answers to read",
};

/** Highlight the parts of the passage the grader quoted. */
function Highlighted({ text, quotes }: { text: string; quotes: string[] }) {
  const lower = text.toLowerCase();
  const spans: [number, number][] = [];
  for (const q of quotes) {
    const i = lower.indexOf(q.toLowerCase());
    if (i >= 0) spans.push([i, i + q.length]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  const out: React.ReactNode[] = [];
  let at = 0;
  spans.forEach(([s, e], k) => {
    if (s < at) return;
    out.push(text.slice(at, s), <mark key={k}>{text.slice(s, e)}</mark>);
    at = e;
  });
  out.push(text.slice(at));
  return <>{out}</>;
}

function Bars({ g }: { g: Grade }) {
  return (
    <div className="bars">
      {(Object.keys(CRITERION_LABEL) as Criterion[]).map((k) => (
        <div className="bar" key={k}>
          <span>{CRITERION_LABEL[k]}</span>
          <i aria-hidden>{[0, 1].map((n) => <b key={n} className={g.scores[k] > n ? "on" : ""} />)}</i>
          <span className="muted">{g.scores[k]} of 2</span>
        </div>
      ))}
    </div>
  );
}

function DownloadButton({ data }: { data: ReportData }) {
  return (
    <button
      className="btn ghost"
      style={{ padding: "8px 14px", fontSize: ".95rem" }}
      onClick={() => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `faham-report-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(a.href);
      }}
    >
      Download report
    </button>
  );
}

export function Report({ data, note, download }: { data: ReportData; note?: React.ReactNode; download?: boolean }) {
  const { summary: s } = data;
  return (
    <main className="stack" style={{ paddingBottom: 72 }}>
      {note}
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}>
        <h1 style={{ maxWidth: "24ch", fontSize: "2.2rem" }}>{data.title}</h1>
        {download && <DownloadButton data={data} />}
      </div>
      <section className="summary" aria-label="Summary">
        <div className="score">{s.total}<small> of {s.max}</small></div>
        <div>
          <h2 style={{ fontSize: "1.3rem" }}>{BAND[s.band]}</h2>
          <p style={{ marginBottom: 8 }}>{s.reading}</p>
          <p className="small muted" style={{ margin: 0 }}>
            This is evidence for a conversation, not a finding about misconduct.
          </p>
        </div>
      </section>
      {s.cautions.length > 0 && (
        <ul className="small">{s.cautions.map((c) => <li key={c}>{c}</li>)}</ul>
      )}

      {data.questions.map((q, i) => {
        const a = data.answers.find((x) => x.questionId === q.id);
        const g = data.grades.find((x) => x.questionId === q.id);
        const passage = data.passages.find((p) => p.id === q.passageId)?.text ?? "";
        const pq = g?.quotes.filter((x) => x.source === "passage").map((x) => x.text) ?? [];
        return (
          <article className="item" key={q.id} aria-labelledby={`q-${q.id}`}>
            <div className="left">
              <p className="kind" style={{ margin: 0 }}>Question {i + 1} of {data.questions.length}: {KIND_LABEL[q.kind].toLowerCase()}, from passage {q.passageId}</p>
              <h3 id={`q-${q.id}`} style={{ marginTop: 6 }}>{q.text}</h3>
              {q.guessable && <p className="small" style={{ margin: "0 0 8px" }}><span className="tag">Could be guessed without the document</span> Too few questions passed the check, so this one was used anyway. Weigh it less.</p>}
              <p className="doc" style={{ lineHeight: 1.6 }}><Highlighted text={passage} quotes={pq} /></p>
              <p className="small muted" style={{ margin: 0 }}>A genuine author might mention: {q.lookFor.join("; ")}</p>
            </div>
            <div>
              {a && a.transcript ? (
                <>
                  <p className="small" style={{ margin: 0 }}>
                    <span className="tag">{a.mode === "voice" ? `Spoken, ${a.seconds}s` : "Typed"}</span>
                    {a.languages.map((l) => <span className="tag" key={l}>{l}</span>)}
                    {a.passageOpened !== undefined && <span className="tag">{a.passageOpened ? "Opened the passage" : "Answered from memory"}</span>}
                  </p>
                  <p className="trans" style={{ marginTop: 10 }}>&ldquo;{a.transcript}&rdquo;</p>
                  {a.languages.some((l) => !/english/i.test(l)) && (
                    <p className="small muted">Meaning used for scoring: {a.gloss}</p>
                  )}
                  {a.followUp && (
                    <>
                      <p className="small" style={{ marginBottom: 4 }}><b>Follow-up:</b> {a.followUp.text}</p>
                      <p className="trans">&ldquo;{a.followUp.transcript || "(no answer)"}&rdquo;</p>
                    </>
                  )}
                </>
              ) : <p className="muted">No answer given.</p>}
              {g && (
                <>
                  <Bars g={g} />
                  <p className="small" style={{ marginBottom: 6 }}><b>{answerTotal(g)} of {MAX_PER_ANSWER}.</b> {g.note}</p>
                  {g.quotes.filter((x) => x.source === "answer").map((x) => <p className="quote small" key={x.text}>{x.text}</p>)}
                </>
              )}
            </div>
          </article>
        );
      })}

      {data.rejected.length > 0 && (
        <details>
          <summary>{data.rejected.length} question{data.rejected.length > 1 ? "s" : ""} thrown out before the viva</summary>
          <p className="small muted" style={{ marginTop: 10 }}>A second model tried to answer every draft question without seeing the document. These ones it answered well enough, so they could not tell a reader from a guesser.</p>
          <ul className="small">
            {data.rejected.map((r) => (
              <li key={r.text} style={{ marginBottom: 10 }}>
                <b>{r.text}</b> <span className="muted">{r.reason}</span>
                {r.blindGuess && <p className="quote" style={{ marginTop: 4 }}>Guess without the document: {r.blindGuess}</p>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </main>
  );
}
