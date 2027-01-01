"use client";

import { useAuth } from "@/context/AuthContext";
import SignInScreen from "@/components/SignInScreen";
import ProfileScreen from "@/components/ProfileScreen";
import Spinner from "@/components/Spinner";

export default function Home() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <main className="screen screen--center">
        <Spinner />
      </main>
    );
  }

  return user ? <ProfileScreen /> : <SignInScreen />;
}
