"use client";

import { useEffect, useRef, useState } from "react";

/**
 * One live subscription per key (e.g. per group or per person), added and
 * removed as the key list changes. Returns the latest value for each key.
 */
export function useKeyedSubs<T>(
  keys: string[],
  subscribe: (key: string, onData: (v: T) => void, onError: (e: unknown) => void) => () => void,
  scope = "",
): Record<string, T> {
  const [values, setValues] = useState<Record<string, T>>({});
  const subs = useRef(new Map<string, () => void>());
  const subscribeRef = useRef(subscribe);
  subscribeRef.current = subscribe;
  const keyStr = [...new Set(keys)].sort().join("|");

  useEffect(() => {
    const map = subs.current;
    const wanted = new Set(keyStr ? keyStr.split("|") : []);
    for (const [k, stop] of map) {
      if (!wanted.has(k)) {
        stop();
        map.delete(k);
        setValues((cur) => {
          const next = { ...cur };
          delete next[k];
          return next;
        });
      }
    }
    for (const k of wanted) {
      if (map.has(k)) continue;
      map.set(
        k,
        subscribeRef.current(
          k,
          (v) => setValues((cur) => ({ ...cur, [k]: v })),
          (e) => console.warn("Subscription failed for", k, e),
        ),
      );
    }
  }, [keyStr]);

  // Re-subscribe everything when the scope changes (e.g. the year).
  useEffect(() => {
    const map = subs.current;
    return () => {
      for (const stop of map.values()) stop();
      map.clear();
      setValues({});
    };
  }, [scope]);

  return values;
}
