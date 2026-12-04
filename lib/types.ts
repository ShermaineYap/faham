import type { Passage } from "./passages";
import type { Quote } from "./quotes";

export type QuestionKind = "choice" | "counterfactual" | "result" | "limitation" | "own-words";

export const KIND_LABEL: Record<QuestionKind, string> = {
  choice: "Why this choice",
  counterfactual: "What would change",
  result: "Reading a result",
  limitation: "Limits",
  "own-words": "In your own words",
};

export type Question = {
  id: string;
  kind: QuestionKind;
  passageId: string;
  text: string;
  /** What a genuine author should be able to mention. Hidden from the student. */
  lookFor: string[];
  /** Set when too few questions passed the closed-book check and this one was used anyway. */
  guessable?: boolean;
};

export type RejectedQuestion = Question & { reason: string; blindGuess?: string };

export type Answer = {
  questionId: string;
  mode: "voice" | "typed";
  /** Verbatim transcript, code-switching kept as spoken. */
  transcript: string;
  /** Meaning-only English rendering used for grading. */
  gloss: string;
  languages: string[];
  seconds: number;
  /** Whether the student expanded the full passage before answering. */
  passageOpened?: boolean;
  followUp?: { text: string; reason: string; transcript: string; gloss: string };
};

export type Criterion = "consistent" | "specific" | "reasoning";

export const CRITERION_LABEL: Record<Criterion, string> = {
  consistent: "Matches the document",
  specific: "Goes beyond the text",
  reasoning: "Explains the why",
};

export type Grade = {
  questionId: string;
  scores: Record<Criterion, 0 | 1 | 2>;
  note: string;
  quotes: Quote[];
  droppedQuotes: number;
};

export type Session = {
  id: string;
  title: string;
  createdAt: string;
  passages: Passage[];
  questions: Question[];
  rejected: RejectedQuestion[];
  answers: Answer[];
  grades: Grade[];
  demo?: boolean;
};
