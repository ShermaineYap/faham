# Faham: check understanding, not English

> Draft for the Devpost "About the project" field. Every bracketed [MEASURE] must be replaced with a number from `npm run study` before submitting, or the sentence removed.

## Inspiration

I'm a computing student in Malaysia. Most of my classmates write in their second or third language, and most of us now use AI somewhere in our assignments, as 94% of UK undergraduates do according to HEPI's 2026 survey. Universities are answering with AI detectors. But in a Stanford study, seven detectors labelled 61% of TOEFL essays by non-native English writers as AI-generated. The students most likely to be wrongly flagged are people like us.

The fair way to check whether someone understands their own work has always been to ask them about it: a viva. Lecturers can't hold one for 300 students, and an English-only viva punishes non-native speakers a second time. So I built one that scales and that listens in the language you think in.

## What it does

A student (or lecturer) uploads the submitted work. Faham:

1. Writes questions tied to specific passages of that work, then **throws out any question a chatbot can answer without reading it**.
2. Asks five questions out loud, one minute each. The student answers in English, Malay, Mandarin, or the mix most Malaysians actually speak. Typing is always an option.
3. Asks **one fair follow-up** when an answer is vague or contradicts the work.
4. Gives the lecturer an **evidence report**: the transcript, the passage each question came from with the quoted parts highlighted, scores on three criteria, and cautions. It never says "cheated" or "AI-written". A person decides.

## Innovation and originality

AI vivas already exist as research prototypes (Oxford's viva simulator, UTS's VivaBuddy, Coursera's AI Viva pilot). Faham differs in three ways:

- **Language-blind scoring.** Answers are transcribed verbatim, code-switching included, then turned into a meaning-only English rendering. The grader only ever sees that rendering, so accent, grammar and language choice cannot move the score.
- **Closed-book question filter.** Every draft question is answered by a second model that has *not* seen the document. If that blind answer would pass, the question is discarded. Only questions that separate readers from guessers survive.
- **Verified evidence.** Every quote the grader cites is checked against the source text, and invented quotes are dropped before a lecturer sees them.

## Technical implementation

- Next.js 15 and TypeScript on Vercel; Google Gemini through `@google/genai` with JSON-schema structured output validated by zod.
- Five model roles: question writer, closed-book judge, listener (speech to code-switched transcript and meaning gloss), follow-up examiner, and grader.
- PDF/DOCX parsing, paragraph-aware chunking into ~140-word passages with stable IDs, and even sampling across long reports.
- No database: the session is sealed with AES-256-GCM and carried by the browser, so expected answers can't be read in dev tools or tampered with.
- Cost guard: per-device daily limit and a demo mode that serves a real stored session.
- 17 unit tests covering chunking, quote verification, question selection, scoring and sealing; a study script for the measurements below.

## Measured results

- Closed-book filter: [MEASURE] of [MEASURE] draft questions rejected as answerable without the document.
- Authors vs non-authors: authors scored [MEASURE] / 30 on average, non-authors who studied the report with AI help for 10 minutes scored [MEASURE] / 30 (n = [MEASURE]).
- Language fairness: the same answer rewritten into polished English, non-native English, Manglish, Malay and English-Mandarin moved the score by [MEASURE] points out of 6 on average.
- Cost and speed: [MEASURE] seconds and about [MEASURE] model calls per viva.

The sample is small. These numbers show the approach can work, not that it is accurate.

## Real-world impact

Malaysian universities teach in English to students who think in Malay, Mandarin, Tamil and Manglish. Faham gives lecturers a fair check they can run at scale, and gives students a way to show they understand their work instead of hoping a detector believes them.

## AI integration and responsible use

- Evidence for a human, never a verdict on misconduct.
- Language is removed before scoring, and the fairness test checks that this holds.
- Consent before recording; audio is transcribed and not stored.
- Typing is always available for students who can't or prefer not to speak.

## Challenges

[Fill in from the build: e.g. getting faithful transcripts of code-switched speech, stopping the gloss from "improving" weak answers.]

## Limitations

- Small study.
- A well-prepared non-author can do well; a nervous author can do badly.
- Transcription can stumble on heavy code-switching or noise; the transcript is shown so a lecturer can catch it.
- The meaning rendering is model-made and shown beside the transcript for checking.

## What's next

Pilot with one APU module, lecturer-set questions, and Tamil support.

## Built with

nextjs, typescript, react, gemini, google-genai, zod, vercel, unpdf, mammoth, vitest
