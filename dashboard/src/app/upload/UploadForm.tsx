"use client";

import Image from "next/image";
import { upload } from "@vercel/blob/client";
import { useState } from "react";
import { MAX_CSV_BYTES } from "@/lib/csv-upload";

const INCOMPLETE_THRESHOLD = 4999;

type FileStatus =
  | { kind: "none" }
  | { kind: "ok"; name: string; rows?: number }
  | { kind: "warning"; name: string; rows: number };

type UploadPhase = "idle" | "uploading" | "processing" | "done" | "error";

export default function UploadForm() {
  const [phase, setPhase] = useState<UploadPhase>("idle");
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [fileStatus, setFileStatus] = useState<FileStatus>({ kind: "none" });

  const busy = phase === "uploading" || phase === "processing";

  function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    setMessage(null);
    setPhase("idle");
    if (!file) { setFileStatus({ kind: "none" }); return; }

    // For large files, preview only enough lines to check for a truncated export.
    const input = e.currentTarget;
    setFileStatus({ kind: "none" });
    if (file.size > MAX_CSV_BYTES) {
      setMessage({ text: `CSV exceeds the ${MAX_CSV_BYTES / 1024 / 1024} MiB limit. Contact the dashboard administrator.`, ok: false });
      return;
    }
    const preview = file.slice(0, 8 * 1024 * 1024);
    const reader = new FileReader();
    reader.onload = (ev) => {
      if (input.files?.[0] !== file) return;
      if (preview.size < file.size) {
        setFileStatus({ kind: "ok", name: file.name });
        return;
      }
      const text = ev.target?.result as string ?? "";
      const rows = text.split("\n").filter((l) => l.trim().length > 0).length - 1;
      setFileStatus(rows <= INCOMPLETE_THRESHOLD
        ? { kind: "warning", name: file.name, rows }
        : { kind: "ok", name: file.name, rows }
      );
    };
    reader.readAsText(preview);
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setMessage(null);

    const form = e.currentTarget;
    const fileInput = form.elements.namedItem("file") as HTMLInputElement | null;
    const file = fileInput?.files?.[0];
    if (!file) { setMessage({ text: "Select a CSV file.", ok: false }); return; }
    if (file.size > MAX_CSV_BYTES || !/\.csv$/i.test(file.name) || !file.size) {
      setMessage({ text: `Choose a nonempty CSV up to ${MAX_CSV_BYTES / 1024 / 1024} MiB.`, ok: false });
      return;
    }

    try {
      setPhase("uploading");
      setProgress(0);

      // Avoid endless waiting if the finalization handshake gets stuck.
      const uploadAbortController = new AbortController();
      const uploadTimeout = window.setTimeout(() => {
        uploadAbortController.abort();
      }, 30 * 60 * 1000);

      let blob;
      try {
        blob = await upload(
          `csv-uploads/${crypto.randomUUID()}.csv`,
          file,
          {
            access: "private",
            contentType: "text/csv",
            handleUploadUrl: "/api/data/upload-handle",
            multipart: true,
            abortSignal: uploadAbortController.signal,
            onUploadProgress: ({ percentage }) => {
              // Keep 100% reserved for the server-side processing phase.
              setProgress(Math.min(99, Math.round(percentage)));
            },
          }
        );
      } finally {
        window.clearTimeout(uploadTimeout);
      }

      setPhase("processing");
      setProgress(100);

      const res = await fetch("/api/data/process", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pathname: blob.pathname, filename: file.name }),
      });

      const text = await res.text();
      let json: { ok?: boolean; error?: string; meta?: { uploadedAt: string; rawRows: number } } = {};
      try { json = JSON.parse(text); } catch { /* plain text error */ }

      if (!res.ok || !json.ok || !json.meta) {
        setMessage({ text: `Processing failed: ${json.error ?? `Unexpected server response (HTTP ${res.status}). Check the dashboard before retrying.`}`, ok: false });
        setPhase("error");
        return;
      }

      setMessage({ text: `Dashboard updated: ${json.meta.rawRows.toLocaleString()} rows processed at ${new Date(json.meta.uploadedAt).toLocaleString()}.`, ok: true });
      setPhase("done");
      form.reset();
      setFileStatus({ kind: "none" });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : "Unknown error";
      const timeoutHint = /abort|aborted/i.test(detail)
        ? " Upload timed out while finalizing. Please retry once; if it repeats, contact support with the upload timestamp."
        : "";
      setMessage({ text: `Upload failed: ${detail}${timeoutHint}`, ok: false });
      setPhase("error");
    }
  }

  const buttonLabel =
    phase === "uploading" ? `Uploading ${progress}%` :
    phase === "processing" ? "Processing..." :
    "Upload & Process";

  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: 16 }}>
      <div className="card" style={{ display: "grid", gap: 12 }}>
        <div>
          <label>
            CSV File
            <input
              name="file"
              type="file"
              accept=".csv"
              required
              disabled={busy}
              onChange={onFileChange}
              style={{ display: "block", marginTop: 6 }}
            />
          </label>
        </div>

        {fileStatus.kind !== "none" && (
          <div style={{ fontSize: 13, color: "var(--color-muted)" }}>
            <strong>{fileStatus.name}</strong>
            {fileStatus.rows !== undefined && ` — ${fileStatus.rows.toLocaleString()} data rows detected`}
          </div>
        )}

        {busy && (
          <div style={{ background: "#e8f4e8", borderRadius: 6, overflow: "hidden", height: 10 }}>
            <div
              style={{
                height: "100%",
                width: `${phase === "processing" ? 100 : progress}%`,
                background: "var(--color-brand)",
                transition: "width 0.3s ease",
              }}
            />
          </div>
        )}
        {busy && (
          <div style={{ fontSize: 12, color: "var(--color-muted)", textAlign: "center" }}>
            {phase === "uploading"
              ? progress >= 99
                ? "Finalizing upload..."
                : `Uploading file... ${progress}%`
              : "Processing data - please wait..."}
          </div>
        )}

        <button type="submit" disabled={busy}>
          {buttonLabel}
        </button>

        {message && (
          <p style={{ margin: 0, fontWeight: 600, color: message.ok ? "#0a3622" : "#842029", background: message.ok ? "#d1e7dd" : "#f8d7da", padding: "10px 14px", borderRadius: 6 }}>
            {message.text}
            {message.ok && <> <a href="/dashboard">View updated dashboard</a></>}
          </p>
        )}
      </div>

      {fileStatus.kind === "warning" && (
        <div className="card" style={{ borderLeft: "4px solid #f0a500", background: "#fffbf0" }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 14 }}>
            <span style={{ fontSize: 28, flexShrink: 0 }}>warning</span>
            <div>
              <div style={{ fontWeight: 700, fontSize: 15, color: "#856404", marginBottom: 6 }}>
                This report seems incomplete!
              </div>
              <p style={{ margin: "0 0 12px", fontSize: 13 }}>
                Only <strong>{fileStatus.rows.toLocaleString()} rows</strong> were detected. When exporting,
                please ensure you select <strong>All results</strong> and not &ldquo;Current result table&rdquo;.
                Use the settings shown below:
              </p>
              <Image
                src="/looker-export-guide.png"
                alt="Looker export dialog - select All results"
                width={480}
                height={340}
                style={{ borderRadius: 8, border: "1px solid #e0c060", maxWidth: "100%", height: "auto" }}
              />
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
