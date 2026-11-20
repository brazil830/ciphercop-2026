import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "../api/endpoints";
import { setToken, setUnauthenticatedHandler } from "../api/client";
import type { Features, User } from "../types";

interface AuthValue {
  user: User | null;
  token: string | null;
  features: Features | null;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

const STORAGE_KEY = "ciphercop.session";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTok] = useState<string | null>(null);
  const [features, setFeatures] = useState<Features | null>(null);

  const clear = useCallback(() => {
    setToken(null);
    setTok(null);
    setUser(null);
    sessionStorage.removeItem(STORAGE_KEY);
  }, []);

  useEffect(() => {
    setUnauthenticatedHandler(clear);
    return () => setUnauthenticatedHandler(null);
  }, [clear]);

  useEffect(() => {
    api.features().then(setFeatures).catch(() => setFeatures({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" }));
  }, []);

  // restore a session after reload (token lives in sessionStorage only; the server still validates it)
  useEffect(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (!saved) return;
    setToken(saved);
    api
      .me()
      .then((u) => {
        setTok(saved);
        setUser(u);
      })
      .catch(clear);
  }, [clear]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password);
    setToken(res.access_token);
    sessionStorage.setItem(STORAGE_KEY, res.access_token);
    setTok(res.access_token);
    setUser(res.user);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* token may already be invalid */
    }
    clear();
  }, [clear]);

  const value = useMemo(() => ({ user, token, features, login, logout }), [user, token, features, login, logout]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

/** Client-side convenience only: the backend enforces every permission. */
export function can(user: User | null, permission: string): boolean {
  return !!user && user.permissions.includes(permission);
}
