import { closedBookCheck, decideFollowUp, draftQuestions, grade, listen, pickFive } from "./agents";
import { sampleSpread, toPassages, type Passage } from "./passages";
import { summarise } from "./report";
import type { Answer, Question, RejectedQuestion } from "./types";

export const MAX_PASSAGES = 40;

export type Prepared = {
  title: string;
  passages: Passage[];
  questions: Question[];
  rejected: RejectedQuestion[];
  stats: { passagesTotal: number; passagesUsed: number; candidates: number; rejected: number };
};

/** Document text -> five anchored, closed-book-checked questions. */
export async function prepare(text: string): Promise<Prepared> {
  const all = toPassages(text);
  if (all.length < 3) throw new Error("This document is too short to question fairly. Upload at least a page of the student's own writing.");
  const used = sampleSpread(all, MAX_PASSAGES);
  const { title, candidates } = await draftQuestions(used);
  const { kept, rejected } = await closedBookCheck(used, candidates);
  const pool = kept.length >= 3 ? kept : [...kept, ...rejected.map((r) => ({ ...r, covered: 2 }))];
  const questions = pickFive(pool);
  const needed = new Set(questions.map((q) => q.passageId));
  return {
    title,
    passages: used.filter((p) => needed.has(p.id)),
    questions,
    rejected,
    stats: { passagesTotal: all.length, passagesUsed: used.length, candidates: candidates.length, rejected: rejected.length },
  };
}

export async function hear(
  q: Question,
  passage: string,
  input: { audioBase64?: string; mimeType?: string; typed?: string },
  withFollowUp: boolean,
) {
  const heard = await listen(input, q.text);
  if (!withFollowUp || !heard.gloss.trim()) return { heard, followUp: null };
  const f = await decideFollowUp(q, passage, heard.gloss);
  return { heard, followUp: f.ask && f.followUp ? { text: f.followUp, reason: f.reason } : null };
}

export async function gradeAll(p: Prepared, answers: Answer[]) {
  const byId = new Map(p.passages.map((x) => [x.id, x.text]));
  const grades = await Promise.all(
    p.questions.map((q) => {
      const a = answers.find((x) => x.questionId === q.id) ?? {
        questionId: q.id, mode: "typed" as const, transcript: "", gloss: "", languages: [], seconds: 0,
      };
      return grade(q, byId.get(q.passageId) ?? "", a);
    }),
  );
  return { grades, summary: summarise(p.questions, answers, grades) };
}
