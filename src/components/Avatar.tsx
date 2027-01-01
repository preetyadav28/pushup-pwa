/** Round avatar: the Google photo, or the first letter of the name. */
export default function Avatar({
  name,
  photoURL,
  size = 36,
}: {
  name: string;
  photoURL: string | null;
  size?: number;
}) {
  const style = { width: size, height: size, fontSize: Math.round(size * 0.42) };
  if (photoURL) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img className="avatar" src={photoURL} alt="" style={style} referrerPolicy="no-referrer" />
    );
  }
  return (
    <span className="avatar avatar--fallback" style={style} aria-hidden="true">
      {(name.trim()[0] ?? "?").toUpperCase()}
    </span>
  );
}
