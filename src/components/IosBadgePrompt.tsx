"use client";

import { useEffect, useState } from "react";
import { isIOS, isStandalone, requestNotifications } from "@/lib/homescreen";

/** iPhone only shows the app-icon badge once notifications are allowed. */
export default function IosBadgePrompt() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(isIOS() && isStandalone() && "Notification" in window && Notification.permission === "default");
  }, []);
  if (!show) return null;
  return (
    <section className="card ios-badge">
      <p className="card__text">
        Allow notifications so the app icon shows how many pushups you have left today. The app won&apos;t send you
        any notifications.
      </p>
      <button
        className="btn btn--primary"
        onClick={async () => {
          await requestNotifications();
          setShow(false);
        }}
      >
        Allow
      </button>
    </section>
  );
}
