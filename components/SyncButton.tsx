"use client";

import { useEffect, useRef, useState } from "react";
import { apiFetch, AuthError } from "../lib/api";
import { RefreshIcon } from "./Icons";

type Status = "idle" | "busy" | "done" | "error";

/** Cooldown after a successful trigger, so a double-tap does not queue a second run. */
const COOLDOWN_MS = 30_000;

/** Starts the "Sync segments" GitHub Action through the Worker (use it when streams have expired). */
export default function SyncButton({ token, onStarted }: { token: string; onStarted?: () => void }) {
  const [status, setStatus] = useState<Status>("idle");
  const [message, setMessage] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    []
  );

  async function start() {
    if (status === "busy" || status === "done") return;
    if (!window.confirm("Start a sync of all streams on GitHub now? It takes a few minutes.")) return;
    setStatus("busy");
    setMessage("");
    try {
      const res = await apiFetch(token, "/api/sync", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error ? String(data.error) : `Could not start sync (HTTP ${res.status})`);
      onStarted?.();
      setStatus("done");
      setMessage(data?.deduplicated ? "A sync is already queued or running; no duplicate was started." : "Sync started. Reload the list in a few minutes.");
      timer.current = setTimeout(() => setStatus("idle"), COOLDOWN_MS);
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof AuthError ? "Token rejected. Lock and sign in again." : err instanceof Error ? err.message : String(err));
    }
  }

  return (
    <div className="sync">
      <button type="button" className="btn btn--full" onClick={start} disabled={status === "busy" || status === "done"}>
        <RefreshIcon size={16} className={status === "busy" ? "icon-spin" : undefined} />
        <span>{status === "busy" ? "Starting sync…" : status === "done" ? "Sync queued" : "Sync all streams"}</span>
      </button>
      {message && (
        <span className={"sync__msg " + (status === "error" ? "error" : "muted")} role={status === "error" ? "alert" : "status"}>
          {message}
        </span>
      )}
    </div>
  );
}
