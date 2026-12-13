"use client";

import { GridIcon, HomeIcon, LockIcon } from "./Icons";

export default function BottomNav({
  activeTab,
  onHome,
  onStreams,
  onAccount,
}: {
  activeTab: "home" | "streams";
  onHome: () => void;
  onStreams: () => void;
  onAccount: () => void;
}) {
  return (
    <nav className="bottom-nav" aria-label="Mobile navigation">
      <button
        type="button"
        className={"bottom-nav__item" + (activeTab === "home" ? " bottom-nav__item--active" : "")}
        aria-current={activeTab === "home" ? "page" : undefined}
        onClick={onHome}
      >
        <HomeIcon size={20} />
        <span>Home</span>
      </button>
      <button
        type="button"
        className={"bottom-nav__item" + (activeTab === "streams" ? " bottom-nav__item--active" : "")}
        aria-current={activeTab === "streams" ? "page" : undefined}
        onClick={onStreams}
      >
        <GridIcon size={20} />
        <span>Catalog</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onAccount}>
        <LockIcon size={20} />
        <span>Lock</span>
      </button>
    </nav>
  );
}
