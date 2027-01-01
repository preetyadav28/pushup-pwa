"use client";

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  updateDoc,
  serverTimestamp,
  Timestamp,
} from "firebase/firestore";
import { localDateKey } from "@/lib/dates";
import { ensureOriginalGroup } from "@/lib/groups";
import {
  getFirebaseAuth,
  getDb,
  getGoogleProvider,
  isFirebaseConfigured,
} from "@/lib/firebase";
import type { UserProfile } from "@/lib/types";

type AuthContextValue = {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  /** False when the build has no Firebase keys, so sign-in can't work yet. */
  configured: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

/**
 * Ensures a /users/{uid} document exists and returns the profile.
 * Creates it on first sign-in, otherwise reads the existing one.
 */
async function ensureUserProfile(user: User): Promise<UserProfile> {
  const ref = doc(getDb(), "users", user.uid);
  const snap = await getDoc(ref);

  if (!snap.exists()) {
    const newProfile: UserProfile = {
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      photoURL: user.photoURL,
      createdAt: serverTimestamp(),
      startDate: localDateKey(new Date()),
    };
    await setDoc(ref, newProfile);
    // Return a client-side timestamp for immediate display (serverTimestamp
    // resolves on the server and isn't readable from the write itself).
    return { ...newProfile, createdAt: Timestamp.now() };
  }

  const existing = snap.data() as UserProfile;
  // Profiles from before missed-day tracking: they join today.
  if (!existing.startDate) {
    const startDate = localDateKey(new Date());
    await updateDoc(ref, { startDate });
    return { ...existing, startDate };
  }
  return existing;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      setLoading(false);
      return;
    }
    let stopProfile: (() => void) | null = null;
    const unsubscribe = onAuthStateChanged(getFirebaseAuth(), async (u) => {
      stopProfile?.();
      stopProfile = null;
      setUser(u);
      try {
        setProfile(u ? await ensureUserProfile(u) : null);
        if (u) {
          getDoc(doc(getDb(), "users", u.uid))
            .then((s) => ensureOriginalGroup(u.uid, (s.data()?.groupIds as string[] | undefined) ?? []))
            .catch((err) => console.warn("First group setup failed:", err));
          // Keep the profile live (name/photo edits on the Profile tab).
          stopProfile = onSnapshot(
            doc(getDb(), "users", u.uid),
            (s) => s.exists() && setProfile(s.data() as UserProfile),
            (err) => console.error("Profile listener failed:", err),
          );
        }
      } catch (err) {
        console.error("Failed to load user profile:", err);
        setProfile(null);
      } finally {
        setLoading(false);
      }
    });
    return () => {
      unsubscribe();
      stopProfile?.();
    };
  }, []);

  const signInWithGoogle = async () => {
    // Popup works across modern mobile browsers. If you later see popup issues
    // inside an installed iOS PWA, swap to signInWithRedirect + getRedirectResult.
    await signInWithPopup(getFirebaseAuth(), getGoogleProvider());
  };

  const signOutUser = async () => {
    await firebaseSignOut(getFirebaseAuth());
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        configured: isFirebaseConfigured,
        signInWithGoogle,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within an AuthProvider");
  return ctx;
}
