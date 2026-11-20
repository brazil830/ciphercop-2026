import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "../api/endpoints";
import { setToken, setUnauthenticatedHandler } from "../api/client";
import type { Features, User } from "../types";

export type VerificationStatus = "verified" | "pending_verification";

interface AuthValue {
  user: User | null;
  token: string | null;
  expiresAt: string | null;
  secondsUntilExpiry: number | null;
  features: Features | null;
  isRestoring: boolean;
  sessionExpired: boolean;
  verificationStatus: VerificationStatus;
  setVerificationStatus: (status: VerificationStatus) => void;
  clearSessionExpired: () => void;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const Ctx = createContext<AuthValue | null>(null);

const STORAGE_KEY = "ciphercop.session";
const EXPIRY_KEY = "ciphercop.session_exp";

function remainingSeconds(expiresAt: string | null): number | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.floor(ms / 1000));
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTok] = useState<string | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [secondsUntilExpiry, setSecondsUntilExpiry] = useState<number | null>(null);
  const [features, setFeatures] = useState<Features | null>(null);
  const [isRestoring, setIsRestoring] = useState<boolean>(() => !!sessionStorage.getItem(STORAGE_KEY));
  const [sessionExpired, setSessionExpired] = useState(false);
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus>("verified");

  const clear = useCallback((expired = false) => {
    setToken(null);
    setTok(null);
    setExpiresAt(null);
    setSecondsUntilExpiry(null);
    setUser(null);
    setVerificationStatus("verified");
    sessionStorage.removeItem(STORAGE_KEY);
    sessionStorage.removeItem(EXPIRY_KEY);
    if (expired) setSessionExpired(true);
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  useEffect(() => {
    setUnauthenticatedHandler(() => clear(true));
    return () => setUnauthenticatedHandler(null);
  }, [clear]);

  useEffect(() => {
    api.features().then(setFeatures).catch(() => setFeatures({ face_match_enabled: false, demo_mode: true, drone_mode: "simulation" }));
  }, []);

  // Restore a session after reload (token lives in sessionStorage only; server validates every request).
  useEffect(() => {
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (!saved) {
      setIsRestoring(false);
      return;
    }
    setToken(saved);
    api
      .me()
      .then((u) => {
        const exp = sessionStorage.getItem(EXPIRY_KEY);
        setTok(saved);
        setExpiresAt(exp);
        setSecondsUntilExpiry(remainingSeconds(exp));
        setUser(u);
        setVerificationStatus("verified");
        setSessionExpired(false);
      })
      .catch(() => clear(false))
      .finally(() => setIsRestoring(false));
  }, [clear]);

  // Track session expiration countdown and clear local session cleanly when TTL elapses.
  useEffect(() => {
    if (!user || !expiresAt) {
      setSecondsUntilExpiry(null);
      return;
    }
    const update = () => {
      const secs = remainingSeconds(expiresAt);
      setSecondsUntilExpiry(secs);
      if (secs !== null && secs <= 0) {
        clear(true);
      }
    };
    update();
    const timer = setInterval(update, 30000);
    return () => clearInterval(timer);
  }, [user, expiresAt, clear]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login(username, password);
    setToken(res.access_token);
    sessionStorage.setItem(STORAGE_KEY, res.access_token);
    sessionStorage.setItem(EXPIRY_KEY, res.expires_at);
    setTok(res.access_token);
    setExpiresAt(res.expires_at);
    setSecondsUntilExpiry(remainingSeconds(res.expires_at));
    setUser(res.user);
    setVerificationStatus("verified");
    setSessionExpired(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      /* token may already be invalid */
    }
    clear(false);
  }, [clear]);

  const value = useMemo(
    () => ({
      user,
      token,
      expiresAt,
      secondsUntilExpiry,
      features,
      isRestoring,
      sessionExpired,
      verificationStatus,
      setVerificationStatus,
      clearSessionExpired,
      login,
      logout,
    }),
    [
      user,
      token,
      expiresAt,
      secondsUntilExpiry,
      features,
      isRestoring,
      sessionExpired,
      verificationStatus,
      clearSessionExpired,
      login,
      logout,
    ],
  );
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
