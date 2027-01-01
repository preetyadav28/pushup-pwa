import type { Timestamp, FieldValue } from "firebase/firestore";

export type UserProfile = {
  uid: string;
  /** From Google. */
  displayName: string | null;
  email: string | null;
  /** From Google. */
  photoURL: string | null;
  // serverTimestamp() when written; a Timestamp when read back.
  createdAt: Timestamp | FieldValue | null;
  /** Local date the person joined ("2027-01-01"); missed days count from the next day. */
  startDate?: string;
  /** Set on the Profile tab; overrides the Google name/photo when present. */
  customName?: string;
  /** Small JPEG as a data URL (no file storage on the free plan). */
  customPhoto?: string;
};

export function publicName(p: Pick<UserProfile, "customName" | "displayName"> | null | undefined): string {
  return p?.customName?.trim() || p?.displayName?.trim() || "Friend";
}

export function publicPhoto(p: Pick<UserProfile, "customPhoto" | "photoURL"> | null | undefined): string | null {
  return p?.customPhoto || p?.photoURL || null;
}
