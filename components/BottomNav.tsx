"use client";

import { GridIcon, HomeIcon, LockIcon, SearchIcon } from "./Icons";
import { useI18n } from "../lib/i18n";

export default function BottomNav({
  activeTab,
  onHome,
  onStreams,
  onSearch,
  onAccount,
}: {
  activeTab: "home" | "streams";
  onHome: () => void;
  onStreams: () => void;
  onSearch: () => void;
  onAccount: () => void;
}) {
  const { t } = useI18n();
  return (
    <nav className="bottom-nav" aria-label={t.mainNavLabel}>
      <button
        type="button"
        className={"bottom-nav__item" + (activeTab === "home" ? " bottom-nav__item--active" : "")}
        aria-current={activeTab === "home" ? "page" : undefined}
        onClick={onHome}
      >
        <HomeIcon size={21} />
        <span>{t.home}</span>
      </button>
      <button
        type="button"
        className={"bottom-nav__item" + (activeTab === "streams" ? " bottom-nav__item--active" : "")}
        aria-current={activeTab === "streams" ? "page" : undefined}
        onClick={onStreams}
      >
        <GridIcon size={21} />
        <span>{t.library}</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onSearch}>
        <SearchIcon size={21} />
        <span>{t.search}</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onAccount}>
        <LockIcon size={21} />
        <span>{t.lock}</span>
      </button>
    </nav>
  );
}
