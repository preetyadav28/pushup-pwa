"use client";

import { useEffect, useState } from "react";
import {
  badgeSupported,
  isIOS,
  isStandalone,
  loadPrefs,
  notificationsSupported,
  periodicSyncSupported,
  requestNotifications,
  savePrefs,
  setBackgroundCheck,
  type HomePrefs,
} from "@/lib/homescreen";

const HOURS = [16, 17, 18, 19, 20, 21, 22];
const hourLabel = (h: number) =>
  new Date(2000, 0, 1, h).toLocaleTimeString(undefined, { hour: "numeric" });

function Toggle({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={`switch ${checked ? "switch--on" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <span className="switch__knob" />
    </button>
  );
}

export default function HomeScreenSettings() {
  const [prefs, setPrefs] = useState<HomePrefs | null>(null);
  const [env, setEnv] = useState({ badge: false, ios: false, standalone: false, periodic: false, notif: false });
  const [badgeNote, setBadgeNote] = useState<string | null>(null);
  const [reminderNote, setReminderNote] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(loadPrefs());
    setEnv({
      badge: badgeSupported(),
      ios: isIOS(),
      standalone: isStandalone(),
      periodic: periodicSyncSupported(),
      notif: notificationsSupported(),
    });
  }, []);

  if (!prefs) return null;

  const update = (next: HomePrefs) => {
    setPrefs(next);
    savePrefs(next);
  };

  const onBadge = async (on: boolean) => {
    setBadgeNote(null);
    if (on && env.ios) {
      // iPhone only shows web-app badges once notifications are allowed.
      const p = await requestNotifications();
      if (p !== "granted") setBadgeNote("Allow notifications for Pushups in iPhone Settings to see the badge.");
    }
    update({ ...prefs, badge: on });
  };

  const onReminder = async (on: boolean) => {
    setReminderNote(null);
    if (on) {
      const p = await requestNotifications();
      if (p !== "granted") {
        setReminderNote("Notifications are blocked. Allow them for this app in your phone settings.");
        return;
      }
      const r = await setBackgroundCheck(true);
      if (r !== "ok") {
        setReminderNote("Install the app (Add to Home screen) and open it from there to turn this on.");
        return;
      }
    }
    update({ ...prefs, reminder: on });
  };

  let badgeHelp = "Shows how many pushups are left today on the app icon.";
  if (!env.badge) badgeHelp = env.ios && !env.standalone
    ? "Add the app to your Home Screen to get the badge."
    : "This browser doesn't support app icon badges.";
  else if (!env.standalone) badgeHelp += " Works once the app is installed.";

  const reminderAvailable = env.periodic && env.notif;
  const reminderHelp = reminderAvailable
    ? "A notification in the evening if today's challenge isn't done. Android may send it a little later than the set time."
    : env.ios
      ? "iPhone doesn't let web apps schedule reminders."
      : "This browser doesn't support background reminders. Use Chrome with the app installed.";

  return (
    <section className="card settings">
      <h2 className="card__heading">Home screen</h2>

      <div className="settings__row">
        <div className="settings__text">
          <p className="settings__label">Pushups left on app icon</p>
          <p className="settings__help">{badgeHelp}</p>
          {badgeNote && <p className="settings__warn">{badgeNote}</p>}
        </div>
        <Toggle label="Pushups left on app icon" checked={prefs.badge && env.badge} disabled={!env.badge} onChange={onBadge} />
      </div>

      <div className="settings__row">
        <div className="settings__text">
          <p className="settings__label">Evening reminder</p>
          <p className="settings__help">{reminderHelp}</p>
          {reminderNote && <p className="settings__warn">{reminderNote}</p>}
          {prefs.reminder && reminderAvailable && (
            <label className="settings__hour">
              From
              <select
                value={prefs.reminderHour}
                onChange={(e) => update({ ...prefs, reminderHour: Number(e.target.value) })}
              >
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hourLabel(h)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <Toggle
          label="Evening reminder"
          checked={prefs.reminder && reminderAvailable}
          disabled={!reminderAvailable}
          onChange={onReminder}
        />
      </div>
    </section>
  );
}
