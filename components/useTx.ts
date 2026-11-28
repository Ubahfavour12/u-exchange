"use client";
import { useState } from "react";

/** Runs one chain action at a time and keeps its busy/error/done state for the UI. */
export function useTx() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");
  const run = async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true); setError(""); setDone("");
    try {
      const r = await fn();
      if (success) setDone(success);
      return r;
    } catch (e) {
      setError((e as Error).message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, done, run };
}
