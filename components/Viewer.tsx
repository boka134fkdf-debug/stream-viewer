"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch, AuthError, type StreamItem } from "../lib/api";
import { isUhd } from "../lib/device";
import { usePlayer } from "../hooks/usePlayer";
import Player from "./Player";
import StreamList, { type ListState } from "./StreamList";

interface Props {
  token: string;
  onAuthFail: () => void;
  onLock: () => void;
}

export default function Viewer({ token, onAuthFail, onLock }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const { state, actions } = usePlayer(videoRef, token);

  const [items, setItems] = useState<StreamItem[]>([]);
  const [listState, setListState] = useState<ListState>("loading");
  const [listError, setListError] = useState("");
  const [active, setActive] = useState<StreamItem | null>(null);

  const ticketRef = useRef(0);
  const authFailRef = useRef(onAuthFail);
  useEffect(() => {
    authFailRef.current = onAuthFail;
  }, [onAuthFail]);

  const loadStreams = useCallback(async () => {
    setListState("loading");
    try {
      const res = await apiFetch(token, "/api/streams");
      if (!res.ok) throw new Error(`Server returned ${res.status}`);
      const data = await res.json();
      setItems(Array.isArray(data?.items) ? data.items : []);
      setListState("ready");
    } catch (err) {
      if (err instanceof AuthError) return authFailRef.current();
      setListError(err instanceof Error ? err.message : String(err));
      setListState("error");
    }
  }, [token]);

  useEffect(() => {
    void loadStreams();
  }, [loadStreams]);

  const select = useCallback(
    async (item: StreamItem) => {
      const ticket = ++ticketRef.current; // a newer click wins over a slower earlier one
      setActive(item);
      actions.begin("Finding stream…");
      try {
        const res = await apiFetch(token, `/api/streams/${encodeURIComponent(String(item.id))}/resolve`, {
          method: "POST",
        });
        const data = await res.json().catch(() => ({}));
        if (ticket !== ticketRef.current) return;
        if (!res.ok || !data?.child_url) {
          actions.fail(data?.error ? String(data.error) : `Could not load stream (HTTP ${res.status})`);
          return;
        }
        await actions.play({
          childUrl: data.child_url,
          referer: data.page_url ?? "",
          preferNative: isUhd(item),
        });
      } catch (err) {
        if (err instanceof AuthError) return authFailRef.current();
        if (ticket === ticketRef.current) actions.fail(err instanceof Error ? err.message : String(err));
      }
    },
    [token, actions]
  );

  // Keep the list rows memoised: they always get the same callback identity.
  const selectRef = useRef(select);
  useEffect(() => {
    selectRef.current = select;
  }, [select]);
  const onSelect = useCallback((item: StreamItem) => void selectRef.current(item), []);

  const activeIndex = active ? items.findIndex((i) => String(i.id) === String(active.id)) : -1;
  const title = active
    ? `#${activeIndex + 1} · ${active.resolution || "unknown"}`
    : "No stream selected";

  return (
    <main className="app">
      <div className="layout">
        <div className="player-col">
          <Player
            videoRef={videoRef}
            state={state}
            title={title}
            badge={active?.label || active?.resolution || "IDLE"}
            onRetry={() => active && void select(active)}
            onResume={actions.resume}
            onNext={activeIndex >= 0 && activeIndex < items.length - 1 ? () => void select(items[activeIndex + 1]) : undefined}
            getDebug={actions.getDebug}
            getExternalUrl={actions.getExternalUrl}
          />
        </div>
        <StreamList
          items={items}
          listState={listState}
          listError={listError}
          activeId={active ? String(active.id) : null}
          onSelect={onSelect}
          onReload={loadStreams}
          onLock={onLock}
        />
      </div>
    </main>
  );
}
