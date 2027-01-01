"use client";

import { useEffect, useState } from "react";
import { previewDate, setPreviewDate } from "@/lib/preview";

export default function PreviewBanner() {
  const [date, setDate] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const param = url.searchParams.get("preview");
    if (param !== null) {
      setPreviewDate(/^\d{4}-\d{2}-\d{2}$/.test(param) ? param : null);
      url.searchParams.delete("preview");
      window.location.replace(url.pathname + url.search + url.hash); // reload with the new date
      return;
    }
    setDate(previewDate());
  }, []);

  if (!date) return null;
  const [y, m, d] = date.split("-").map(Number);
  const label = new Date(y, m - 1, d).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return (
    <div className="preview-banner" role="status">
      <span>Preview: pretending it&apos;s {label}. View only.</span>
      <button
        type="button"
        onClick={() => {
          setPreviewDate(null);
          window.location.reload();
        }}
      >
        Exit
      </button>
    </div>
  );
}
