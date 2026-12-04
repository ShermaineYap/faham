# Faham

**Check that students understand their work, not their English.**

Faham ("understand" in Malay) is an AI viva. It reads a student's submitted work, asks five questions about specific passages, lets the student answer out loud in any mix of English, Malay or Mandarin, and gives the lecturer an evidence report. It never says whether a student cheated.

Built for SLAY HACKS 2026. Live: https://faham-zeta.vercel.app

## Why

AI detectors guess, and they guess worst about second-language writers: in a Stanford study, seven detectors labelled 61% of TOEFL essays by non-native English writers as AI-generated ([Stanford HAI, 2023](https://hai.stanford.edu/news/ai-detectors-biased-against-non-native-english-writers)). Meanwhile 94% of UK undergraduates use generative AI on assessed work ([HEPI 2026](https://www.hepi.ac.uk/reports/student-generative-ai-survey-2026/)). The fair check is a conversation about the work, but lecturers cannot hold one with every student, and an English-only conversation penalises the same students twice.

## How it works

```
upload (PDF/DOCX/TXT)
   │  extract text, split into ~140-word passages P1..Pn
   ▼
question agent ──► 9 candidate questions, each anchored to a passage, with "points a genuine author would mention"
   ▼
closed-book check ──► a second model answers every candidate WITHOUT the document;
   │                  a judge rejects candidates the blind answer covers fully
   ▼
pick five: one per kind (why, what-if, result, limits, own words), distinct passages, least guessable first
   ▼
student answers (voice, 60 s, or typed with paste disabled)
   │  listening agent: verbatim code-switched transcript + meaning-only English gloss
   │  follow-up agent: one fair follow-up if the answer is vague, partial or contradicts the passage
   ▼
grading agent (sees only the meaning gloss, so language and fluency cannot count)
   │  scores consistent / specific / reasoning (0-2 each) with quotes
   │  every quote is verified against the passage or answer; invented quotes are dropped
   ▼
evidence report for a human: transcript, passage with quoted parts highlighted, scores, cautions
```

Other details:
- **No database.** The session (passages, questions, expected points) travels as an AES-256-GCM sealed token, so the student cannot read the expected points in dev tools or tamper with them.
- **Cost guard.** Live sessions are limited per device per day (`LIVE_SESSIONS_PER_DAY`), and `LIVE_MODE=off` turns the deployment into demo-only. The sample report is a real stored session.
- **Model.** Google Gemini via `@google/genai`, structured JSON output checked with zod. Model id is configurable (`GEMINI_MODEL`).

## Run it

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY and SESSION_SECRET
npm run dev                  # http://localhost:3000
npm test                     # unit tests for chunking, quote checks, picking, scoring, sealing
```

## Measuring it

```bash
npm run study -- prepare report.pdf eval/private/r1         # questions + closed-book rejections
npm run study -- grade eval/private/r1                      # author vs non-author gap from people/<name>/q1..q5
npm run study -- fairness eval/private/r1 answers.json      # same answer in 5 registers/languages: does the score move?
```

`eval/private/` is git-ignored so participants' answers never reach the repo.

## Results

Measured on the author's own 143-page ODL report through the live site (details in `docs/devpost-story.md`):

- 5 of 12 draft questions were answered convincingly by a model that never saw the report, and were set aside.
- The same answer content written five ways scored 29, 30, 30, 29 and 29 out of 30 (polished English, second-language English, Manglish, Malay, English + Mandarin). Vague answers scored 9 and triggered a follow-up every time.
- These use test answers, not a study with real students.

## Limitations

- Small study; scores are evidence for a conversation, not a measurement of authorship.
- A well-prepared non-author can do well, and a nervous author can do badly.
- Speech recognition can stumble on heavy code-switching or noisy rooms; the transcript is shown so a lecturer can spot this.
- The meaning-only gloss is produced by a model and could smooth or distort an answer; it is shown next to the transcript for checking.
- The per-device limit is in memory and resets when the server restarts.

## Responsible use

- Faham reports how well answers match the work. A person decides what that means.
- Language, accent and grammar are removed before scoring, and the fairness test checks that this holds.
- Consent is asked before recording. Faham stores nothing after the session; answers go to the Gemini API for transcription and scoring. On the free tier Google may use inputs to improve its products, so a real deployment should use a paid tier.
- Typing is always available.

## Licence

MIT
