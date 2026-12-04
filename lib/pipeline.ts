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
  stats: { passagesTotal: number; passagesUsed: number; candidates: number; rejected: number; guessableUsed: number; rounds: number };
};

/** Document text -> five anchored, closed-book-checked questions. */
export async function prepare(text: string): Promise<Prepared> {
  const all = toPassages(text);
  if (all.length < 3) throw new Error("This document is too short to question fairly. Upload at least a page of the student's own writing.");
  const used = sampleSpread(all, MAX_PASSAGES);
  const first = await draftQuestions(used);
  let candidates = first.candidates;
  let { kept, rejected, guessable } = await closedBookCheck(used, candidates);
  let rounds = 1;
  if (kept.length < 5) {
    // Second round: ask for questions that hinge on details only this document has.
    const more = await draftQuestions(used, {
      tooGuessable: guessable.map((q) => q.text),
      idOffset: candidates.length,
    });
    const second = await closedBookCheck(used, more.candidates);
    candidates = [...candidates, ...more.candidates];
    kept = [...kept, ...second.kept];
    rejected = [...rejected, ...second.rejected];
    guessable = [...guessable, ...second.guessable];
    rounds = 2;
  }
  // If still short, reuse the guessable ones, but say so instead of hiding it.
  let questions = pickFive(kept);
  if (questions.length < 5) {
    // Fill from guessable questions on passages not already asked about, one per passage.
    const usedPassages = new Set(questions.map((q) => q.passageId));
    const seen = new Set<string>();
    const fresh = guessable.filter((g) => {
      if (usedPassages.has(g.passageId) || seen.has(g.passageId)) return false;
      seen.add(g.passageId);
      return true;
    });
    const fill = pickFive(fresh.map((g) => ({ ...g, guessable: true }))).slice(0, 5 - questions.length);
    questions = [...questions, ...fill].map((q, i) => ({ ...q, id: `Q${i + 1}` }));
  }
  const asked = new Set(questions.map((q) => q.text));
  rejected = rejected.filter((r) => !asked.has(r.text));
  const title = first.title;
  const needed = new Set(questions.map((q) => q.passageId));
  return {
    title,
    passages: used.filter((p) => needed.has(p.id)),
    questions,
    rejected,
    stats: {
      passagesTotal: all.length,
      passagesUsed: used.length,
      candidates: candidates.length,
      rejected: rejected.length,
      guessableUsed: questions.filter((q) => q.guessable).length,
      rounds,
    },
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
