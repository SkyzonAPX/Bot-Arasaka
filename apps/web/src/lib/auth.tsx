'use client';

import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import useSWR from 'swr';
import { apiFetch } from './api';

export interface Me {
  user: { id: string; username: string; globalName: string | null; avatar: string | null };
  role: string | null;
  grants: string[];
  csrfToken: string;
}

interface AuthValue {
  me: Me;
  can: (permission: string) => boolean;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const { data } = useSWR<Me>('/api/v1/me', (url: string) => apiFetch<Me>(url), {
    revalidateOnFocus: true,
    shouldRetryOnError: false,
  });

  const logout = useCallback(async () => {
    await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    window.location.href = '/login';
  }, []);

  const value = useMemo<AuthValue | null>(() => {
    if (!data) return null;
    const grants = new Set(data.grants);
    return { me: data, can: (p) => grants.has(p), logout };
  }, [data, logout]);

  if (!value) return <>{fallback}</>;
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth doit être utilisé dans <AuthProvider>.');
  return ctx;
}
