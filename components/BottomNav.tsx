"use client";

import { GridIcon, HomeIcon, LockIcon, SearchIcon } from "./Icons";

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
  return (
    <nav className="bottom-nav" aria-label="Main">
      <button
        type="button"
        className={"bottom-nav__item" + (activeTab === "home" ? " bottom-nav__item--active" : "")}
        aria-current={activeTab === "home" ? "page" : undefined}
        onClick={onHome}
      >
        <HomeIcon size={22} />
        <span>Home</span>
      </button>
      <button
        type="button"
        className={"bottom-nav__item" + (activeTab === "streams" ? " bottom-nav__item--active" : "")}
        aria-current={activeTab === "streams" ? "page" : undefined}
        onClick={onStreams}
      >
        <GridIcon size={22} />
        <span>Library</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onSearch}>
        <SearchIcon size={22} />
        <span>Search</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onAccount}>
        <LockIcon size={22} />
        <span>Lock</span>
      </button>
    </nav>
  );
}
