import Link from "next/link";

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div>
          <h1>Check that students understand their work, not their English.</h1>
          <p>
            AI detectors guess, and they guess worst about people writing in a second language.
            Faham asks five questions about passages from the student&apos;s own submission. They answer
            out loud in English, Malay, Mandarin or all three, and the lecturer gets the evidence.
          </p>
          <p style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 28 }}>
            <Link className="btn" href="/viva">Start a viva</Link>
            <Link className="btn ghost" href="/demo">See a sample report</Link>
          </p>
        </div>

        <div aria-label="Example: a question pinned to a passage of a student's report">
          <div className="sheet">
            <span className="pid" style={{ top: 30 }}>P14</span>
            <p className="doc">
              We surveyed stalls at two hawker centres over one week. Stalls that sold by weight
              threw away less rice than stalls that sold fixed portions, so <mark>we dropped the
              portion-size reminder from the final app and kept the stock-level alert</mark>.
            </p>
          </div>
          <div className="pin">
            Why did you <b>drop the reminder</b> instead of testing it further?
          </div>
          <p className="small muted" style={{ marginTop: 12 }}>An illustrative passage, not real student work.</p>
        </div>
      </section>

      <ol className="steps" aria-label="How a viva works">
        <li>
          <h3>Upload the submission</h3>
          <p className="muted">PDF, Word or text. Faham writes questions that only make sense to someone who has read it, and throws out any that a chatbot could answer blind.</p>
        </li>
        <li>
          <h3>Answer out loud</h3>
          <p className="muted">One minute per question, in any mix of languages. If an answer is vague, Faham asks one fair follow-up. Typing is always an option.</p>
        </li>
        <li>
          <h3>Read the evidence</h3>
          <p className="muted">Each answer is scored against the passage it came from, with quotes you can check. Scoring sees meaning only, never grammar or accent.</p>
        </li>
      </ol>

      <section className="never">
        <h2>What Faham will not do</h2>
        <ul>
          <li>Say whether a student cheated or used AI. It shows how well the answers match the work; a person decides what that means.</li>
          <li>Mark down an answer for its language, accent or grammar.</li>
          <li>Keep recordings. Faham stores nothing after the session; answers are sent to Google’s Gemini API to be transcribed and scored.</li>
        </ul>
      </section>
    </main>
  );
}
