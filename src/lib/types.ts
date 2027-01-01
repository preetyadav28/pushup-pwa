import type { Timestamp, FieldValue } from "firebase/firestore";

export type UserProfile = {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;
  // serverTimestamp() when written; a Timestamp when read back.
  createdAt: Timestamp | FieldValue | null;
};
