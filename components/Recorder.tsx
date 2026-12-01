"use client";
import { useEffect, useRef, useState } from "react";

export type Recording = { audioBase64: string; mimeType: string; seconds: number };

const LIMIT = 60;

function pickMime(): string {
  const options = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
  return options.find((m) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) ?? "";
}

async function toBase64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function Recorder({ onDone, disabled }: { onDone: (r: Recording) => void; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "recording" | "denied">("idle");
  const [left, setLeft] = useState(LIMIT);
  const rec = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => () => { if (timer.current) clearInterval(timer.current); rec.current?.stream.getTracks().forEach((t) => t.stop()); }, []);

  async function start() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = pickMime();
      const r = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: r.mimeType || "audio/webm" });
        const seconds = Math.round((Date.now() - started.current) / 1000);
        onDone({ audioBase64: await toBase64(blob), mimeType: (r.mimeType || "audio/webm").split(";")[0], seconds });
      };
      rec.current = r;
      started.current = Date.now();
      r.start();
      setState("recording");
      setLeft(LIMIT);
      timer.current = setInterval(() => {
        const l = LIMIT - Math.floor((Date.now() - started.current) / 1000);
        setLeft(l);
        if (l <= 0) stop();
      }, 250);
    } catch {
      setState("denied");
    }
  }

  function stop() {
    if (timer.current) clearInterval(timer.current);
    timer.current = null;
    if (rec.current?.state === "recording") rec.current.stop();
    setState("idle");
  }

  if (state === "denied") return <p className="error">Microphone access was blocked. Allow it in your browser settings, or type your answer instead.</p>;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
      {state === "recording" ? (
        <>
          <button className="btn rec" onClick={stop}>Stop and send</button>
          <span className="timer" aria-live="polite" aria-label={`${left} seconds left`}>0:{String(Math.max(left, 0)).padStart(2, "0")}</span>
        </>
      ) : (
        <button className="btn" onClick={start} disabled={disabled}>Record answer</button>
      )}
    </div>
  );
}
