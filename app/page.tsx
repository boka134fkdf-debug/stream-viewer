"use client";

import { useEffect, useState } from "react";
import { tokenStore } from "../lib/api";
import TokenGate from "../components/TokenGate";
import Viewer from "../components/Viewer";

export default function Page() {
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
        onSubmit={(t) => {
          tokenStore.set(t);
          setGateError("");
          setToken(t);
        }}
      />
    );
  }

  return (
    <Viewer
      token={token}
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
