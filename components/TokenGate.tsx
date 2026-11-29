"use client";

import { useState } from "react";

export default function TokenGate({ error, onSubmit }: { error: string; onSubmit: (token: string) => void }) {
  const [draft, setDraft] = useState("");

  return (
    <main className="gate-wrap">
      <form
        className="panel gate"
        onSubmit={(e) => {
          e.preventDefault();
          const t = draft.trim();
          if (t) onSubmit(t);
        }}
      >
        <h1 className="gate__title">Private viewer</h1>
        <label className="gate__label" htmlFor="token">
          Access token
        </label>
        <input
          id="token"
          className="input"
          type="password"
          autoComplete="current-password"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-invalid={!!error}
          aria-describedby={error ? "token-error" : undefined}
          autoFocus
        />
        {error && (
          <p id="token-error" className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn--primary" disabled={!draft.trim()}>
          Unlock
        </button>
      </form>
    </main>
  );
}
