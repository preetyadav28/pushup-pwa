/**
 * Shown only on large screens (handled purely in CSS so there's no hydration
 * mismatch). On phones/tablets it stays hidden and the app renders normally.
 */
export default function MobileGate() {
  return (
    <div className="desktop-gate">
      <div className="desktop-gate__card">
        <div className="desktop-gate__badge">📱</div>
        <h1>Open on your phone</h1>
        <p>
          Pushup Tracker uses your phone camera to count reps, so it&apos;s built
          for mobile and tablet screens. Open this page on your phone — or add it
          to your home screen — to get started.
        </p>
      </div>
    </div>
  );
}
