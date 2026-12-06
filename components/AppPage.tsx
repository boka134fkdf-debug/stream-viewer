"use client";

import { useEffect, useState } from "react";
import { tokenStore } from "../lib/api";
import TokenGate from "./TokenGate";
import Viewer, { type Screen } from "./Viewer";

export default function AppPage({ screen }: { screen: Screen }) {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [gateError, setGateError] = useState("");

  useEffect(() => {
    setToken(tokenStore.get());
    setReady(true);
  }, []);

  if (!ready) return null;

  if (!token) {
    return (
      <TokenGate
        error={gateError}
        onSubmit={(value) => {
          tokenStore.set(value);
          setGateError("");
          setToken(value);
        }}
      />
    );
  }

  return (
    <Viewer
      token={token}
      screen={screen}
      onAuthFail={() => {
        tokenStore.clear();
        setGateError("Token rejected. Please try again.");
        setToken(null);
      }}
      onLock={() => {
        tokenStore.clear();
        setToken(null);
      }}
    />
  );
}
