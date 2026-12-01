import type { Answer, Criterion, Grade, Question } from "./types";

export const MAX_PER_ANSWER = 6;

export function answerTotal(g: Grade): number {
  return g.scores.consistent + g.scores.specific + g.scores.reasoning;
}

export type Summary = {
  total: number;
  max: number;
  percent: number;
  byCriterion: Record<Criterion, number>;
  answered: number;
  asked: number;
  band: "strong" | "mixed" | "weak" | "incomplete";
  /** Plain-language reading for the lecturer. Never a verdict on misconduct. */
  reading: string;
  cautions: string[];
};

/**
 * Turn per-answer grades into an evidence summary. Bands describe how well
 * the answers engaged with the document; they are deliberately not labelled
 * "author" / "not author", because a nervous author can score low and a
 * prepared non-author can score high.
 */
export function summarise(questions: Question[], answers: Answer[], grades: Grade[]): Summary {
  const asked = questions.length;
  const answered = answers.filter((a) => a.transcript.trim().length > 0).length;
  const byCriterion: Record<Criterion, number> = { consistent: 0, specific: 0, reasoning: 0 };
  let total = 0;
  for (const g of grades) {
    total += answerTotal(g);
    for (const k of Object.keys(byCriterion) as Criterion[]) byCriterion[k] += g.scores[k];
  }
  const max = asked * MAX_PER_ANSWER;
  const percent = max ? Math.round((total / max) * 100) : 0;

  const cautions: string[] = [];
  if (answered < asked) cautions.push(`${asked - answered} of ${asked} questions were not answered.`);
  const short = answers.filter((a) => a.mode === "voice" && a.seconds < 10).length;
  if (short) cautions.push(`${short} spoken answer${short > 1 ? "s were" : " was"} under 10 seconds.`);
  const dropped = grades.reduce((n, g) => n + g.droppedQuotes, 0);
  if (dropped) cautions.push(`${dropped} grader quote${dropped > 1 ? "s" : ""} could not be found in the source and ${dropped > 1 ? "were" : "was"} removed.`);
  const multi = answers.filter((a) => a.languages.length > 1).length;
  if (multi) cautions.push(`${multi} answer${multi > 1 ? "s" : ""} mixed languages. Scoring used a meaning-only rendering, so language choice did not count for or against.`);

  let band: Summary["band"];
  if (answered < Math.ceil(asked / 2)) band = "incomplete";
  else if (percent >= 65) band = "strong";
  else if (percent >= 40) band = "mixed";
  else band = "weak";

  const reading = {
    strong: "The answers engage closely with specific parts of the document and explain the reasoning behind them.",
    mixed: "Some answers engage with the document in detail; others stay general. Worth a short conversation about the weaker ones.",
    weak: "Most answers stay general or do not match the document. Talk with the student before drawing any conclusion: nerves, audio problems or a misread question can all cause this.",
    incomplete: "Too few answers to read anything into. Offer the student another attempt, typed if speaking is difficult.",
  }[band];

  return { total, max, percent, byCriterion, answered, asked, band, reading, cautions };
}
