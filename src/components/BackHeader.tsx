"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** Page header with a centred title and a back chevron. */
export default function BackHeader({ title, fallback }: { title: ReactNode; fallback: string }) {
  const router = useRouter();
  return (
    <header className="backheader">
      <button
        className="backheader__btn"
        aria-label="Back"
        onClick={() => (window.history.length > 1 ? router.back() : router.push(fallback))}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m15 6-6 6 6 6" />
        </svg>
      </button>
      <h1 className="backheader__title">{title}</h1>
      <span aria-hidden="true" />
    </header>
  );
}
