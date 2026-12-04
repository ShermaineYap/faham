import { readFile } from "node:fs/promises";
import path from "node:path";
import Link from "next/link";
import { Report, type ReportData } from "@/components/Report";

export const dynamic = "force-static";

async function load(): Promise<ReportData | null> {
  try {
    return JSON.parse(await readFile(path.join(process.cwd(), "public/demo/session.json"), "utf8"));
  } catch {
    return null;
  }
}

export default async function Demo() {
  const data = await load();
  if (!data) {
    return (
      <main className="stack" style={{ maxWidth: 680, padding: "24px 0 72px" }}>
        <h1 style={{ fontSize: "2.2rem" }}>No sample report yet</h1>
        <p>The sample is a real viva recorded on this app and saved without the audio. It has not been recorded on this deployment yet.</p>
        <p><Link className="btn" href="/viva">Start a viva</Link></p>
      </main>
    );
  }
  return (
    <Report
      data={data}
      note={
        <p className="small muted" style={{ marginTop: 8, maxWidth: "70ch" }}>
          A saved session, so you can see a finished report without using the API. The questions, passages and grades
          are real output from Faham on the developer&apos;s own 143-page deep learning report. The answers are typed test
          answers written in Manglish for testing, not a recorded viva.
        </p>
      }
    />
  );
}
