import { z } from "zod";
import { generateJson } from "./llm";
import type { Passage } from "./passages";
import { quoteFound, verifyQuotes } from "./quotes";
import type { Answer, Grade, Question, QuestionKind, RejectedQuestion } from "./types";

const KINDS: QuestionKind[] = ["choice", "counterfactual", "result", "limitation", "own-words"];

const passageBlock = (ps: Passage[]) => ps.map((p) => `[${p.id}] ${p.text}`).join("\n\n");

/* ------------------------------------------------------------------ */
/* 1. Question agent                                                   */
/* ------------------------------------------------------------------ */

const QuestionsOut = z.object({
  title: z.string(),
  candidates: z
    .array(
      z.object({
        kind: z.enum(["choice", "counterfactual", "result", "limitation", "own-words"]),
        passageId: z.string(),
        text: z.string(),
        lookFor: z.array(z.string()).min(1).max(4),
      }),
    )
    .min(5),
});

const QUESTION_SYSTEM = `You prepare a short oral check (a viva) on a piece of student work.
The goal is to see whether the person answering understands THIS document and the thinking behind it, not the topic in general.
The student will SEE the anchored passage on screen while answering. So never ask for anything that can be read off the passage (a number, a name, a list, what it "says"). Ask for what sits behind the passage:
- why a choice was made and what the alternatives were,
- what would change if a decision, number or condition were different,
- how a result should be interpreted and what it does not show,
- what the weakest point is and how they would fix it,
- how they would explain an idea from the passage to someone else, in their own words.
Rules:
- Anchor questions only to passages the student wrote themselves: their explanations, designs, analysis, results and reflections. Never anchor to the assignment brief, task requirements, marking rubric, cover page, table of contents, reference list, copied code listings or quoted sources. If a requirement came from the brief, do not ask why they chose it; ask how they met it or what trade-off it forced.
- The premise must be accurate. Only refer to choices, results and alternatives the document actually describes; never assume the student chose something the document says they rejected.
- If the passage already states the reason for something, do not ask for that reason. Ask one step further: which rejected alternative came closest and why, what the choice cost, what they would do with different constraints, or what evidence would change their mind.
- Every question is anchored to one passage id, but NEVER mention passage ids, "the passage", "the document" or "according to" in the question text. Talk to the student as "you": "Why did you…", "What would happen if you…".
- One sentence, plain English, under 30 words, answerable aloud in under a minute.
- "lookFor" lists 1-4 concrete points a genuine author would likely mention, drawn from the passage, the rest of the document, or what they imply.
- Do not ask about the student's identity, honesty or use of AI.`;

export async function draftQuestions(passages: Passage[], round: { tooGuessable?: string[]; idOffset?: number } = {}) {
  const ask = round.tooGuessable?.length
    ? `These earlier questions were too easy to answer from general knowledge alone:\n- ${round.tooGuessable.join("\n- ")}\n\nWrite 8 new candidate questions that hinge on details only THIS document contains: its own numbers and results, the specific problems it ran into, surprising findings, and the limitations it admits. A person who knows the subject well but has not read this document should not be able to answer them. Cover different passages from before where possible. Also give the document a short title.`
    : `Write 12 candidate questions: at least one of each kind (${KINDS.join(", ")}), spread across different passages. Also give the document a short title.`;
  const out = await generateJson(QuestionsOut, QUESTION_SYSTEM, [
    `Document passages:\n\n${passageBlock(passages)}`,
    ask,
  ], { temperature: 0.6, thinking: "LOW" });
  const offset = round.idOffset ?? 0;
  const candidates: Question[] = out.candidates
    .map((c) => ({ ...c, passageId: normalisePassageId(c.passageId, passages) }))
    .filter((c): c is typeof c & { passageId: string } => c.passageId !== null)
    .map((c, i) => ({ id: `Q${offset + i + 1}`, ...c }));
  if (candidates.length < out.candidates.length) {
    console.warn(`[faham] dropped ${out.candidates.length - candidates.length} questions with unknown passage ids: ${out.candidates.map((c) => c.passageId).join(",")}`);
  }
  return { title: out.title, candidates };
}

/** Accept "P14", "p14", "14", "[P14]" or "Passage 14" for a passage that exists. */
export function normalisePassageId(raw: string, passages: Passage[]): string | null {
  const n = raw.match(/\d+/)?.[0];
  if (!n) return null;
  const id = `P${Number(n)}`;
  return passages.some((p) => p.id === id) ? id : null;
}

/* ------------------------------------------------------------------ */
/* 2. Closed-book check: reject questions answerable without the doc  */
/* ------------------------------------------------------------------ */

const BlindOut = z.object({ answers: z.array(z.object({ id: z.string(), answer: z.string() })) });
const JudgeOut = z.object({
  verdicts: z.array(
    z.object({
      id: z.string(),
      premiseOk: z.boolean(),
      covered: z.number().int().min(0).max(2),
      guessQuote: z.string(),
      reason: z.string(),
    }),
  ),
});

/**
 * A second model answers every candidate question WITHOUT seeing the document,
 * the way a student with a chatbot and no reading would. A judge then checks
 * how much of the expected content that blind answer covers. Questions the
 * blind answer covers fully (2) are rejected as too generic.
 */
export async function closedBookCheck(passages: Passage[], candidates: Question[]) {
  const blind = await generateJson(
    BlindOut,
    "Answer each question as well as you can in 2-3 sentences. You have not seen the document it refers to; make your best plausible guess.",
    [candidates.map((c) => `${c.id}: ${c.text}`).join("\n")],
    { temperature: 0.4 },
  );
  const byId = new Map(passages.map((p) => [p.id, p.text]));
  const judge = await generateJson(
    JudgeOut,
    `For each question, do two checks.
1. premiseOk: is everything the question assumes actually stated or clearly implied by the passage? A question that assumes the author compared, tested or chose something the passage does not mention has premiseOk=false.
2. covered: would the Guess, written without seeing the document, pass as a real answer? Judge ONLY what the Guess itself says, never what the passage says.
covered=2: the Guess itself contains the key document-specific points a real author would give.
covered=1: partly right but generic or vague.
covered=0: wrong or missing the document-specific points.
3. guessQuote: copy, word for word, the sentence from the Guess that covers the expected points. Empty if covered is 0.
"reason": one sentence about the Guess.`,
    [
      candidates
        .map(
          (c) =>
            `${c.id}\nQuestion: ${c.text}\nPassage: ${byId.get(c.passageId)}\nExpected points: ${c.lookFor.join("; ")}\nGuess: ${blind.answers.find((a) => a.id === c.id)?.answer ?? "(none)"}`,
        )
        .join("\n\n---\n\n"),
    ],
  );
  const guessById = new Map(blind.answers.map((a) => [a.id, a.answer]));
  // Verify the judge: a "covered" verdict must quote the blind guess itself. If
  // the quote is not in the guess, the judge was reading the passage instead.
  const verdict = new Map(
    judge.verdicts.map((v) => {
      const guess = guessById.get(v.id) ?? "";
      const verified = v.covered < 2 || (v.guessQuote.trim().length > 0 && quoteFound(v.guessQuote, guess, 0.8));
      return [v.id, verified ? v : { ...v, covered: 1, reason: `${v.reason} (not confirmed in the guess, so kept)` }];
    }),
  );
  const kept: (Question & { covered: number })[] = [];
  const rejected: RejectedQuestion[] = [];
  const guessable: (Question & { covered: number })[] = [];
  for (const c of candidates) {
    const v = verdict.get(c.id);
    if (v && !v.premiseOk) rejected.push({ ...c, reason: `Assumes something the document does not say: ${v.reason}` });
    else if (v && v.covered >= 2) {
      rejected.push({ ...c, reason: `Answerable without the document: ${v.reason}`, blindGuess: guessById.get(c.id) });
      guessable.push({ ...c, covered: 2 });
    } else kept.push({ ...c, covered: v?.covered ?? 0 });
  }
  return { kept, rejected, guessable };
}

/** Choose up to 5 questions: one per kind where possible, least guessable first, distinct passages. */
export function pickFive(kept: (Question & { covered: number })[]): Question[] {
  const sorted = [...kept].sort((a, b) => a.covered - b.covered);
  const chosen: (Question & { covered: number })[] = [];
  const usedPassages = new Set<string>();
  // Fill the scarcest kinds first so a common kind cannot take the only passage a rare kind needs.
  const count = (k: QuestionKind) => sorted.filter((c) => c.kind === k).length;
  const order = [...KINDS].sort((a, b) => count(a) - count(b));
  for (const kind of order) {
    const q = sorted.find((c) => c.kind === kind && !usedPassages.has(c.passageId));
    if (q) {
      chosen.push(q);
      usedPassages.add(q.passageId);
    }
  }
  for (const q of sorted) {
    if (chosen.length >= 5) break;
    if (!chosen.includes(q)) chosen.push(q);
  }
  // Present in a natural order: why, what-if, results, limits, own words.
  chosen.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  return chosen.slice(0, 5).map(({ covered: _c, ...q }, i) => ({ ...q, id: `Q${i + 1}` }) as Question);
}

/* ------------------------------------------------------------------ */
/* 3. Listening: transcribe and render meaning-only English           */
/* ------------------------------------------------------------------ */

const HeardOut = z.object({
  transcript: z.string(),
  gloss: z.string(),
  languages: z.array(z.string()),
});

const LISTEN_SYSTEM = `You transcribe a student's spoken answer. Students in Malaysia often mix English, Malay, Mandarin, Cantonese, Tamil and Manglish in one sentence.
- "transcript": exactly what was said, in the languages used, keeping code-switching, fillers removed. Do not translate, correct or tidy grammar.
- "gloss": a plain English rendering of the MEANING only. Keep every claim, number and reason the speaker gave, including mistakes and uncertainty. Do not add anything, do not improve the argument, do not make it sound more fluent or more academic than the content warrants. Use short, flat sentences.
- "languages": the languages heard, e.g. ["English", "Malay"].
If the audio is silent or unintelligible, return empty strings.`;

export async function listen(input: { audioBase64?: string; mimeType?: string; typed?: string }, question: string) {
  const parts: (string | { inlineData: { data: string; mimeType: string } })[] = [`The question was: "${question}"`];
  if (input.audioBase64) parts.push({ inlineData: { data: input.audioBase64, mimeType: input.mimeType || "audio/webm" } });
  else parts.push(`Typed answer:\n${input.typed ?? ""}`);
  return generateJson(HeardOut, LISTEN_SYSTEM, parts, { temperature: 0 });
}

/* ------------------------------------------------------------------ */
/* 4. Follow-up agent                                                  */
/* ------------------------------------------------------------------ */

const FollowOut = z.object({
  ask: z.boolean(),
  reason: z.enum(["vague", "contradicts-document", "partial", "none"]),
  followUp: z.string(),
});

export async function decideFollowUp(q: Question, passage: string, gloss: string) {
  return generateJson(
    FollowOut,
    `You are a fair examiner deciding whether ONE follow-up question is needed.
Ask a follow-up only if the answer is vague, only partly answers, or contradicts the passage. Otherwise set ask=false.
The follow-up must give the student a fair second chance: point to the specific part they skipped or contradicted, without revealing the answer.
Judge content only. Ignore grammar, accent, fluency and which language was used.`,
    [`Question: ${q.text}\nPassage [${q.passageId}]: ${passage}\nPoints a genuine author might mention: ${q.lookFor.join("; ")}\nAnswer (meaning only): ${gloss || "(no answer)"}`],
  );
}

/* ------------------------------------------------------------------ */
/* 5. Grading agent (language-blind: sees only the meaning gloss)     */
/* ------------------------------------------------------------------ */

const GradeOut = z.object({
  consistent: z.number().int().min(0).max(2),
  specific: z.number().int().min(0).max(2),
  reasoning: z.number().int().min(0).max(2),
  note: z.string(),
  quotes: z.array(z.object({ text: z.string(), source: z.enum(["passage", "answer"]) })).max(4),
});

const GRADE_SYSTEM = `You score how well an answer shows understanding of a specific passage from the answerer's own submitted work.
You see only a plain-English meaning rendering of the answer, so language, accent and fluency are already removed. Never reward or penalise style.
Score each 0, 1 or 2:
- consistent: does the answer agree with what the passage says? (2 = fully, 1 = partly or vaguely, 0 = contradicts or unrelated)
- specific: does it add concrete detail the question did not give away, such as numbers, names, steps or alternatives considered? (2 = several, 1 = one, 0 = none)
- reasoning: does it explain why, not only what? (2 = clear reason, 1 = hinted, 0 = none)
"note": one or two neutral sentences a lecturer can read. Do not speculate about cheating, AI use or honesty.
"quotes": 1-4 SHORT exact quotes (3-15 words) copied character-for-character from the passage or from the answer that justify the scores.`;

export async function grade(q: Question, passage: string, a: Answer): Promise<Grade> {
  const answerText = [a.gloss, a.followUp?.gloss ? `Follow-up "${a.followUp.text}": ${a.followUp.gloss}` : ""]
    .filter(Boolean)
    .join("\n");
  if (!answerText.trim()) {
    return { questionId: q.id, scores: { consistent: 0, specific: 0, reasoning: 0 }, note: "No answer was given.", quotes: [], droppedQuotes: 0 };
  }
  const out = await generateJson(GradeOut, GRADE_SYSTEM, [
    `Question: ${q.text}\nPassage [${q.passageId}]: ${passage}\nPoints a genuine author might mention: ${q.lookFor.join("; ")}\nAnswer (meaning only):\n${answerText}`,
  ], { temperature: 0, thinking: "LOW" });
  const { kept, dropped } = verifyQuotes(out.quotes, passage, answerText);
  return {
    questionId: q.id,
    scores: {
      consistent: out.consistent as 0 | 1 | 2,
      specific: out.specific as 0 | 1 | 2,
      reasoning: out.reasoning as 0 | 1 | 2,
    },
    note: out.note,
    quotes: kept,
    droppedQuotes: dropped.length,
  };
}
