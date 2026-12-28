import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, post } from './api';
import type { Role, User } from './types';

interface AuthValue {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  can: (...roles: Role[]) => boolean;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api<{ user: User }>('/auth/me').then((result) => setUser(result.user)).catch(() => setUser(null)).finally(() => setLoading(false));
    const unauthorized = () => setUser(null);
    window.addEventListener('auth:unauthorized', unauthorized);
    return () => window.removeEventListener('auth:unauthorized', unauthorized);
  }, []);

  const login = useCallback(async (username: string, password: string) => {
    const result = await post<{ user: User }>('/auth/login', { username, password });
    setUser(result.user);
  }, []);

  const logout = useCallback(async () => {
    await post('/auth/logout', {});
    setUser(null);
  }, []);

  const value = useMemo<AuthValue>(() => ({
    user,
    loading,
    login,
    logout,
    can: (...roles: Role[]) => Boolean(user && roles.includes(user.role)),
  }), [user, loading, login, logout]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used within AuthProvider');
  return value;
}
