"use client";

export default function BottomNav({
  onHome,
  onStreams,
  onAccount,
}: {
  onHome: () => void;
  onStreams: () => void;
  onAccount: () => void;
}) {
  return (
    <nav className="bottom-nav" aria-label="Main navigation">
      <button type="button" className="bottom-nav__item bottom-nav__item--active" aria-current="page" onClick={onHome}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z" /></svg>
        <span>Home</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onStreams}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM8 5l3 5M14 5l3 5M4 12h16" /></svg>
        <span>Streams</span>
      </button>
      <button type="button" className="bottom-nav__item" onClick={onAccount}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>
        <span>Account</span>
      </button>
    </nav>
  );
}
