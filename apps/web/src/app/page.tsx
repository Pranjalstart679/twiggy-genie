"use client";

import { useEffect, useState } from "react";
import { apiFetch, type UserProfile } from "@/lib/api";
import { AuthScreen } from "@/components/AuthScreen";
import { GenieWorkspace } from "@/components/GenieWorkspace";

const STORAGE_KEY = "twiggy_genie_token";

export default function HomePage() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserProfile | null>(null);
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    const saved = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (!saved) {
      setBooting(false);
      return;
    }
    apiFetch<{ user: UserProfile }>("/api/profile", {}, saved)
      .then((res) => {
        setToken(saved);
        setUser(res.user);
      })
      .catch(() => {
        localStorage.removeItem(STORAGE_KEY);
      })
      .finally(() => setBooting(false));
  }, []);

  if (booting) {
    return (
      <div className="min-h-screen flex items-center justify-center text-sm text-zinc-500">
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!token || !user) {
    return (
      <AuthScreen
        onAuthenticated={(newToken, newUser) => {
          localStorage.setItem(STORAGE_KEY, newToken);
          setToken(newToken);
          setUser(newUser);
        }}
      />
    );
  }

  return (
    <GenieWorkspace
      token={token}
      user={user}
      onUserUpdated={setUser}
      onLogout={() => {
        localStorage.removeItem(STORAGE_KEY);
        setToken(null);
        setUser(null);
      }}
    />
  );
}
