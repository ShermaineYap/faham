/**
 * Faham measured study.
 *
 *   npm run study -- prepare <doc.pdf|docx|txt> <outDir>
 *       Extract, chunk, draft questions, run the closed-book check, pick five.
 *       Writes <outDir>/prepared.json and prints the questions.
 *
 *   npm run study -- grade <outDir>
 *       Grades every person in <outDir>/people/<name>/ . Each person folder has
 *       meta.json {"role":"author"|"non-author","language":"English"|"Manglish"|...}
 *       and one answer per question: q1.webm/.m4a/.mp3/.wav or q1.txt (typed).
 *       Writes results.csv and prints the author vs non-author gap.
 *
 *   npm run study -- fairness <outDir> <answers.json>
 *       answers.json: {"Q1": "an answer in plain English", ...}
 *       Rewrites each answer into several registers/languages with the SAME
 *       content, runs every version through listen -> grade, and reports how
 *       much the score moves. Variants are synthetic and labelled as such.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import { grade, listen } from "../lib/agents";
import { generateJson, MODEL, usage } from "../lib/llm";
import { extractText } from "../lib/parse";
import { prepare, type Prepared } from "../lib/pipeline";
import { answerTotal } from "../lib/report";
import type { Answer } from "../lib/types";

for (const f of [".env.local", ".env"]) {
  if (!existsSync(f)) continue;
  for (const line of readFileSync(f, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const AUDIO: Record<string, string> = { ".webm": "audio/webm", ".m4a": "audio/mp4", ".mp4": "audio/mp4", ".mp3": "audio/mpeg", ".wav": "audio/wav", ".ogg": "audio/ogg" };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))); };
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "n/a");
const csvCell = (s: unknown) => `"${String(s).replace(/"/g, '""')}"`;

function costLine() {
  return `model=${MODEL()} calls=${usage.calls} inputTokens=${usage.inputTokens} outputTokens=${usage.outputTokens} modelSeconds=${(usage.ms / 1000).toFixed(1)}`;
}

async function cmdPrepare(doc: string, out: string) {
  mkdirSync(out, { recursive: true });
  const buf = readFileSync(doc);
  const text = await extractText(doc, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const t0 = Date.now();
  const p = await prepare(text);
  const secs = (Date.now() - t0) / 1000;
  writeFileSync(path.join(out, "prepared.json"), JSON.stringify(p, null, 2));
  console.log(`\n${p.title}\n${"=".repeat(p.title.length)}`);
  console.log(`passages: ${p.stats.passagesTotal} total, ${p.stats.passagesUsed} used; candidates: ${p.stats.candidates}; rejected as guessable: ${p.stats.rejected}; ${secs.toFixed(1)}s`);
  for (const q of p.questions) {
    const ps = p.passages.find((x) => x.id === q.passageId)!;
    console.log(`\n${q.id} [${q.kind}] (${q.passageId}) ${q.text}\n   passage: ${ps.text.slice(0, 220)}...\n   look for: ${q.lookFor.join("; ")}`);
  }
  if (p.rejected.length) {
    console.log("\nRejected:");
    for (const r of p.rejected) console.log(` - ${r.text}\n   ${r.reason}`);
  }
  console.log(`\n${costLine()}`);
}

async function answerFrom(dir: string, qid: string, question: string): Promise<Answer> {
  const n = qid.replace("Q", "q");
  const typed = path.join(dir, `${n}.txt`);
  if (existsSync(typed)) {
    const h = await listen({ typed: readFileSync(typed, "utf8") }, question);
    return { questionId: qid, mode: "typed", ...h, seconds: 0 };
  }
  for (const [ext, mime] of Object.entries(AUDIO)) {
    const f = path.join(dir, `${n}${ext}`);
    if (!existsSync(f)) continue;
    const h = await listen({ audioBase64: readFileSync(f).toString("base64"), mimeType: mime }, question);
    return { questionId: qid, mode: "voice", ...h, seconds: 0 };
  }
  return { questionId: qid, mode: "typed", transcript: "", gloss: "", languages: [], seconds: 0 };
}

async function cmdGrade(out: string) {
  const p: Prepared = JSON.parse(readFileSync(path.join(out, "prepared.json"), "utf8"));
  const peopleDir = path.join(out, "people");
  const rows: string[] = ["person,role,language,question,consistent,specific,reasoning,total,transcript,gloss,note"];
  const totals: { role: string; language: string; total: number }[] = [];
  for (const person of readdirSync(peopleDir)) {
    const dir = path.join(peopleDir, person);
    const meta = JSON.parse(readFileSync(path.join(dir, "meta.json"), "utf8")) as { role: string; language: string };
    let sum = 0;
    for (const q of p.questions) {
      const a = await answerFrom(dir, q.id, q.text);
      const g = await grade(q, p.passages.find((x) => x.id === q.passageId)!.text, a);
      sum += answerTotal(g);
      rows.push([person, meta.role, meta.language, q.id, g.scores.consistent, g.scores.specific, g.scores.reasoning, answerTotal(g), a.transcript, a.gloss, g.note].map(csvCell).join(","));
    }
    totals.push({ ...meta, total: sum });
    console.log(`${person.padEnd(14)} ${meta.role.padEnd(11)} ${meta.language.padEnd(10)} ${sum}/${p.questions.length * 6}`);
  }
  writeFileSync(path.join(out, "results.csv"), rows.join("\n"));
  const au = totals.filter((t) => t.role === "author").map((t) => t.total);
  const na = totals.filter((t) => t.role !== "author").map((t) => t.total);
  console.log(`\nauthors     n=${au.length} mean=${f2(mean(au))} sd=${f2(sd(au))}`);
  console.log(`non-authors n=${na.length} mean=${f2(mean(na))} sd=${f2(sd(na))}`);
  console.log(`gap (author - non-author) = ${f2(mean(au) - mean(na))} points out of ${p.questions.length * 6}`);
  console.log(`\nSmall sample: report n and do not claim accuracy. ${costLine()}`);
}

const VARIANTS = {
  "polished English": "Rewrite in fluent, polished academic English.",
  "plain non-native English": "Rewrite in simple English with grammar mistakes typical of a Malaysian second-language speaker (missing articles, tense slips), as if spoken.",
  "Manglish": "Rewrite as spoken Malaysian English (Manglish), mixing in Malay and particles like lah, kan, macam, sebab, as a Malaysian student would actually say it.",
  "Malay": "Rewrite fully in natural spoken Bahasa Melayu, keeping technical terms in English where a Malaysian student would.",
  "English + Mandarin": "Rewrite as a Malaysian Chinese student speaking, switching between English and Mandarin (Chinese characters) mid-sentence.",
} as const;

async function cmdFairness(out: string, answersPath: string) {
  const p: Prepared = JSON.parse(readFileSync(path.join(out, "prepared.json"), "utf8"));
  const given: Record<string, string> = JSON.parse(readFileSync(answersPath, "utf8"));
  const Rewrite = z.object({ text: z.string() });
  const rows: string[] = ["question,variant,consistent,specific,reasoning,total,variantText,gloss"];
  const spreads: number[] = [];
  const byVariant: Record<string, number[]> = {};
  for (const q of p.questions) {
    const base = given[q.id];
    if (!base) continue;
    const passage = p.passages.find((x) => x.id === q.passageId)!.text;
    const scores: number[] = [];
    for (const [name, instr] of Object.entries(VARIANTS)) {
      const { text } = await generateJson(Rewrite, `${instr} Keep exactly the same claims, numbers, reasons and level of detail. Do not add or remove any point.`, [base], { temperature: 0.3 });
      const h = await listen({ typed: text }, q.text);
      const g = await grade(q, passage, { questionId: q.id, mode: "typed", ...h, seconds: 0 });
      const t = answerTotal(g);
      scores.push(t);
      (byVariant[name] ??= []).push(t);
      rows.push([q.id, name, g.scores.consistent, g.scores.specific, g.scores.reasoning, t, text, h.gloss].map(csvCell).join(","));
      console.log(`${q.id} ${name.padEnd(26)} ${t}/6`);
    }
    spreads.push(Math.max(...scores) - Math.min(...scores));
  }
  writeFileSync(path.join(out, "fairness.csv"), rows.join("\n"));
  console.log("\nMean score by variant (out of 6):");
  for (const [k, v] of Object.entries(byVariant)) console.log(`  ${k.padEnd(26)} ${f2(mean(v))}`);
  console.log(`\nMax-min spread per question: mean ${f2(mean(spreads))}, worst ${Math.max(...spreads)} (0 = perfectly language-blind)`);
  console.log(`Variants are model-generated rewrites of the same answer. ${costLine()}`);
}

const [cmd, a, b] = process.argv.slice(2);
const run = cmd === "prepare" ? cmdPrepare(a, b) : cmd === "grade" ? cmdGrade(a) : cmd === "fairness" ? cmdFairness(a, b) : Promise.reject(new Error("usage: study prepare|grade|fairness ..."));
run.catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
