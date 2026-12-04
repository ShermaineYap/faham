import { describe, expect, it } from "vitest";
import { pickFive } from "@/lib/agents";
import { cleanText, sampleSpread, toPassages } from "@/lib/passages";
import { normalise, quoteFound, verifyQuotes } from "@/lib/quotes";
import { summarise } from "@/lib/report";
import { seal, unseal } from "@/lib/seal";
import type { Answer, Grade, Question } from "@/lib/types";

const para = (n: number, w = "word") => Array.from({ length: n }, (_, i) => `${w}${i}`).join(" ") + ".";

describe("passages", () => {
  it("drops page numbers and collapses whitespace", () => {
    expect(cleanText("Intro  text\n12\nPage 3 of 40\nMore")).toBe("Intro text\nMore");
  });

  it("gives sequential ids and keeps every word", () => {
    const doc = [para(60, "a"), para(200, "b"), para(30, "c"), para(400, "d")].join("\n\n");
    const ps = toPassages(doc);
    expect(ps.map((p) => p.id)).toEqual(ps.map((_, i) => `P${i + 1}`));
    const total = ps.reduce((n, p) => n + p.text.split(/\s+/).length, 0);
    expect(total).toBe(60 + 200 + 30 + 400);
  });

  it("splits very long paragraphs at sentence boundaries", () => {
    const long = Array.from({ length: 30 }, (_, i) => `Sentence number ${i} has a few more words here.`).join(" ");
    const ps = toPassages(long);
    expect(ps.length).toBeGreaterThan(1);
    for (const p of ps) expect(p.text.trim().endsWith(".")).toBe(true);
  });

  it("samples evenly across the document", () => {
    const ps = Array.from({ length: 100 }, (_, i) => ({ id: `P${i + 1}`, text: "x" }));
    const s = sampleSpread(ps, 10);
    expect(s).toHaveLength(10);
    expect(s[0].id).toBe("P1");
    expect(s[9].id).toBe("P91");
  });
});

describe("quote verification", () => {
  const passage = "The GRU with a two-stroke window reached the best validation accuracy, beating the Bi-LSTM.";

  it("accepts exact quotes regardless of case and punctuation", () => {
    expect(quoteFound("the GRU with a two-stroke window", passage)).toBe(true);
    expect(quoteFound("“beating the Bi-LSTM”", passage)).toBe(true);
  });

  it("accepts a near-exact quote with one word changed", () => {
    expect(quoteFound("GRU with a two stroke window reached the top validation accuracy", passage)).toBe(true);
  });

  it("rejects invented quotes", () => {
    expect(quoteFound("the transformer reached 90% accuracy on the test set", passage)).toBe(false);
  });

  it("rejects short fuzzy quotes", () => {
    expect(quoteFound("GRU won", passage)).toBe(false);
  });

  it("splits kept and dropped by source", () => {
    const r = verifyQuotes(
      [
        { text: "beating the Bi-LSTM", source: "passage" },
        { text: "I tried three window sizes", source: "answer" },
        { text: "beating the Bi-LSTM", source: "answer" },
      ],
      passage,
      "Honestly I tried three window sizes first.",
    );
    expect(r.kept).toHaveLength(2);
    expect(r.dropped).toEqual([{ text: "beating the Bi-LSTM", source: "answer" }]);
  });

  it("normalises accents and quotes", () => {
    expect(normalise("Café ‘déjà’ vu!")).toBe("cafe deja vu");
  });
});

const q = (id: string, kind: Question["kind"], passageId: string): Question => ({ id, kind, passageId, text: id, lookFor: ["x"] });

describe("pickFive", () => {
  it("prefers one question per kind on distinct passages, least guessable first", () => {
    const pool = [
      { ...q("a", "choice", "P1"), covered: 1 },
      { ...q("b", "choice", "P2"), covered: 0 },
      { ...q("c", "counterfactual", "P2"), covered: 0 },
      { ...q("d", "result", "P3"), covered: 1 },
      { ...q("e", "limitation", "P4"), covered: 0 },
      { ...q("f", "own-words", "P5"), covered: 1 },
      { ...q("g", "result", "P6"), covered: 0 },
    ];
    const five = pickFive(pool);
    expect(five).toHaveLength(5);
    expect(new Set(five.map((x) => x.kind)).size).toBe(5);
    expect(five.map((x) => x.id)).toEqual(["Q1", "Q2", "Q3", "Q4", "Q5"]);
    // The only counterfactual is on P2, so the choice question must come from P1, not P2.
    expect(five[0].kind).toBe("choice");
    expect(five[0].passageId).toBe("P1");
    expect(new Set(five.map((x) => x.passageId)).size).toBe(5);
    // Among two result questions on free passages, the less guessable one wins.
    expect(five.find((x) => x.kind === "result")?.passageId).toBe("P6");
  });

  it("returns fewer than five when the pool is small", () => {
    expect(pickFive([{ ...q("a", "choice", "P1"), covered: 0 }])).toHaveLength(1);
  });
});

describe("summarise", () => {
  const qs = [q("Q1", "choice", "P1"), q("Q2", "result", "P2")];
  const ans = (id: string, extra: Partial<Answer> = {}): Answer => ({ questionId: id, mode: "voice", transcript: "t", gloss: "g", languages: ["English"], seconds: 40, ...extra });
  const gr = (id: string, s: 0 | 1 | 2): Grade => ({ questionId: id, scores: { consistent: s, specific: s, reasoning: s }, note: "", quotes: [], droppedQuotes: 0 });

  it("computes totals and a strong band", () => {
    const s = summarise(qs, [ans("Q1"), ans("Q2")], [gr("Q1", 2), gr("Q2", 2)]);
    expect(s.total).toBe(12);
    expect(s.max).toBe(12);
    expect(s.band).toBe("strong");
  });

  it("flags incomplete sessions instead of scoring them as weak", () => {
    const qs3 = [...qs, q("Q3", "limitation", "P3")];
    const s = summarise(qs3, [ans("Q1")], [gr("Q1", 0), gr("Q2", 0), gr("Q3", 0)]);
    expect(s.band).toBe("incomplete");
  });

  it("notes mixed-language answers, short answers and dropped quotes", () => {
    const g = { ...gr("Q1", 1), droppedQuotes: 2 };
    const s = summarise(qs, [ans("Q1", { languages: ["English", "Malay"], seconds: 5 }), ans("Q2")], [g, gr("Q2", 1)]);
    expect(s.band).toBe("mixed");
    expect(s.cautions.join(" ")).toMatch(/mixed languages/);
    expect(s.cautions.join(" ")).toMatch(/under 10 seconds/);
    expect(s.cautions.join(" ")).toMatch(/2 grader quotes/);
  });

  it("never uses misconduct language", () => {
    for (const band of [[2, 2], [1, 1], [0, 0]] as const) {
      const s = summarise(qs, [ans("Q1"), ans("Q2")], [gr("Q1", band[0]), gr("Q2", band[1])]);
      expect(s.reading).not.toMatch(/cheat|plagiar|ai-generated|dishonest/i);
    }
  });
});

describe("seal", () => {
  it("round-trips and rejects tampering", () => {
    const t = seal({ lookFor: ["secret point"] });
    expect(t).not.toContain("secret");
    expect(unseal<{ lookFor: string[] }>(t).lookFor[0]).toBe("secret point");
    const bad = t.slice(0, -4) + (t.endsWith("AAAA") ? "BBBB" : "AAAA");
    expect(() => unseal(bad)).toThrow();
  });
});

import { rankFlash } from "@/lib/llm";
describe("rankFlash", () => {
  it("puts stable flash first, lite last, and skips old, preview and live models", () => {
    const ids = ["models/gemini-2.0-flash", "models/gemini-3.8-flash", "models/gemini-3.8-flash-lite", "models/gemini-live-2.5-flash-preview", "models/gemini-2.5-flash", "models/gemini-3.8-pro"];
    expect(rankFlash(ids)[0]).toBe("gemini-3.8-flash");
    expect(rankFlash(ids)).toEqual(["gemini-3.8-flash", "gemini-3.8-flash-lite"]);
  });
});

import { sentences, stripRunningHeaders } from "@/lib/passages";
describe("PDF clean-up", () => {
  it("strips a running header glued to the first sentence and a page-number footer", () => {
    const bodies = [
      "The GRU model with a two-stroke window was chosen after comparing four window lengths on validation data.",
      "ShuttleSet22 gives stroke-level labels, which makes sequence modelling possible without any video processing.",
      "Random Forest and bigram baselines set the floor that every neural model had to beat to be worth keeping.",
      "Keras Tuner ran a random search over learning rate, units and dropout across thirty separate trials.",
      "Drop and clear strokes were confused most often, which matches how similar they look from the baseline.",
    ];
    const body = (n: number) => bodies[n - 1];
    const pages = [1, 2, 3, 4, 5].map((n) => `CT118-3-3-ODL Individual Assignment APD3F2601CS(DA) ${body(n)} Page ${n} of 40`);
    const out = stripRunningHeaders(pages);
    expect(out[0]).toBe(body(1));
    expect(out[4]).toBe(body(5));
  });

  it("leaves pages alone when nothing repeats", () => {
    const pages = ["alpha beta gamma delta epsilon zeta eta theta", "one two three four five six seven eight", "red green blue cyan magenta yellow black white"];
    expect(stripRunningHeaders(pages)).toEqual(pages);
  });

  it("does not end a sentence at et al., e.g. or decimals", () => {
    const s = sentences("BadmintonDB (Ban et al. 2024) was rejected, e.g. for size. Accuracy was 61.3 percent. Done.");
    expect(s.map((x) => x.trim())).toEqual(["BadmintonDB (Ban et al. 2024) was rejected, e.g. for size.", "Accuracy was 61.3 percent.", "Done."]);
  });

  it("rejoins words split by a line-break hyphen", () => {
    expect(cleanText("a computer- vision problem and sequence- modelling")).toBe("a computer-vision problem and sequence-modelling");
  });
});

describe("PDF clean-up keeps structure", () => {
  it("keeps line breaks inside a page", () => {
    const topics = ["Datasets", "Baselines", "Tuning", "Results"];
    const pages = topics.map((t, n) => `HEADER LINE X\n${t} section opens here\nThis page explains ${t.toLowerCase()} and ends on ${t.toUpperCase()}\nFooter Name ${n + 1}`);
    const out = stripRunningHeaders(pages);
    expect(out[0].startsWith("Datasets section")).toBe(true);
    expect(out[0]).toContain("\nThis page explains datasets");
    expect(out[0].endsWith("ends on DATASETS")).toBe(true);
  });
});

import { normalisePassageId } from "@/lib/agents";
describe("normalisePassageId", () => {
  const ps = [{ id: "P9", text: "" }, { id: "P14", text: "" }];
  it("accepts common spellings of an existing id and rejects unknown ones", () => {
    expect(normalisePassageId("P14", ps)).toBe("P14");
    expect(normalisePassageId("14", ps)).toBe("P14");
    expect(normalisePassageId("[p9]", ps)).toBe("P9");
    expect(normalisePassageId("Passage 14", ps)).toBe("P14");
    expect(normalisePassageId("P15", ps)).toBeNull();
    expect(normalisePassageId("intro", ps)).toBeNull();
  });
});

describe("footer in the middle of a page", () => {
  it("removes a running footer that is followed by a heading", () => {
    const pages = [
      "Opening words about rallies and data. Footer Uni JANE DOE 39",
      "Whole rallies are removed when a stroke is bad. 2.4 Data Cleaning Footer Uni JANE DOE 40 More text after the heading",
      "Another page talks about window length choices. Footer Uni JANE DOE 41",
      "Final page covers the tuned model and its score. Footer Uni JANE DOE 42",
    ];
    const out = stripRunningHeaders(pages);
    expect(out[1]).toBe("Whole rallies are removed when a stroke is bad. 2.4 Data Cleaning More text after the heading");
    expect(out.join(" ")).not.toContain("JANE DOE");
  });
});
