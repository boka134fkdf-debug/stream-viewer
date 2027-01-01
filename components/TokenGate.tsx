"use client";

import { useState } from "react";
import { useI18n } from "../lib/i18n";
import { FilmIcon } from "./Brand";
import { AlertIcon, EyeIcon, EyeOffIcon, LockIcon } from "./Icons";
import ThemeSwitcher from "./ThemeSwitcher";

export default function TokenGate({ error, onSubmit }: { error: string; onSubmit: (token: string) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const [revealed, setRevealed] = useState(false);

  return (
    <main className="gate-wrap page-enter">
      <div className="gate-topbar">
        <ThemeSwitcher />
      </div>
      <form
        className="panel gate"
        onSubmit={(e) => {
          e.preventDefault();
          const t = draft.trim();
          if (t) onSubmit(t);
        }}
      >
        <div className="gate__header">
          <span className="brand__logo brand__logo--lg">
            <FilmIcon size={24} />
          </span>
          <div className="gate__titles">
            <p className="eyebrow">{t.privateLibrary}</p>
            <h1 className="gate__title">Stream Viewer</h1>
          </div>
        </div>
        <p className="gate__subtitle">{t.gateSubtitle}</p>
        <div className="gate__field">
          <label className="gate__label" htmlFor="token">
            {t.accessTokenLabel}
          </label>
          <div className="input-wrap">
            <input
              id="token"
              className="input input--with-action"
              type={revealed ? "text" : "password"}
              autoComplete="current-password"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t.accessTokenPlaceholder}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? "token-error" : undefined}
              autoFocus
            />
            <button
              type="button"
              className="input-action"
              aria-label={revealed ? t.hideToken : t.showToken}
              aria-pressed={revealed}
              onClick={() => setRevealed((v) => !v)}
            >
              {revealed ? <EyeOffIcon size={18} /> : <EyeIcon size={18} />}
            </button>
          </div>
        </div>
        {error && (
          <p id="token-error" className="gate__error" role="alert">
            <AlertIcon size={16} />
            <span>{error}</span>
          </p>
        )}
        <button type="submit" className="btn btn--primary gate__submit" disabled={!draft.trim()}>
          <LockIcon size={16} />
          <span>{t.unlock}</span>
        </button>
      </form>
    </main>
  );
}
