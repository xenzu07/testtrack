import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import type { ReactNode } from 'react';
import { api, setUnauthorizedHandler, TOKEN_KEY, USER_KEY } from './api';
import type { Role } from './types';
import { closeSocket } from './socket';
import { unsubscribeBrowser } from './notifications';
import { DASHBOARD_ROLES } from './access';

export interface AuthUser {
  id: string;
  fullName: string;
  role: Role;
  // from the server: what this role may do (see access.ts)
  permissions: string[];
  // a new Super Admin or Developer sets their own password first
  mustChangePassword?: boolean;
}

interface AuthContextValue {
  user: AuthUser | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  // after a password change the server issues a new token for this browser
  replaceToken: (token: string) => void;
  logoutEverywhere: () => Promise<void>;
  // after the forced password change
  passwordChanged: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function readStoredUser(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(USER_KEY);
    return raw && sessionStorage.getItem(TOKEN_KEY)
      ? (JSON.parse(raw) as AuthUser)
      : null;
  } catch {
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(readStoredUser);

  const logout = useCallback(() => {
    // this browser stops getting the account's pushes (best effort)
    void unsubscribeBrowser(sessionStorage.getItem(TOKEN_KEY));
    closeSocket();
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(USER_KEY);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.post<{ accessToken: string; user: AuthUser }>(
      '/auth/login',
      { email, password },
    );
    const { accessToken, user: u } = res.data;
    // the backend enforces roles too; this just gives a clear message
    if (!DASHBOARD_ROLES.includes(u.role)) {
      throw new Error(
        'This dashboard is for the GSO, administrators and developers. Please use the mobile app.',
      );
    }
    const safeUser: AuthUser = {
      id: u.id,
      fullName: u.fullName,
      role: u.role,
      permissions: u.permissions ?? [],
      mustChangePassword: u.mustChangePassword,
    };
    sessionStorage.setItem(TOKEN_KEY, accessToken);
    sessionStorage.setItem(USER_KEY, JSON.stringify(safeUser));
    setUser(safeUser);
  }, []);

  const replaceToken = useCallback((token: string) => {
    sessionStorage.setItem(TOKEN_KEY, token);
    closeSocket(); // reconnects with the new token on next use
    window.dispatchEvent(new Event('facilitrack:session-renewed'));
  }, []);

  // a session saved before permissions existed (or after a role change)
  // picks up the current role and permissions from the server
  useEffect(() => {
    if (!user) return;
    let gone = false;
    api
      .get<{ role: Role; fullName: string; permissions: string[]; mustChangePassword?: boolean }>('/auth/me')
      .then((r) => {
        if (gone) return;
        setUser((u) => {
          if (!u) return u;
          const next = { ...u, role: r.data.role, fullName: r.data.fullName, permissions: r.data.permissions, mustChangePassword: r.data.mustChangePassword };
          sessionStorage.setItem(USER_KEY, JSON.stringify(next));
          return next;
        });
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
    // once per signed-in user
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const passwordChanged = useCallback(() => {
    setUser((u) => {
      if (!u) return u;
      const next = { ...u, mustChangePassword: false };
      sessionStorage.setItem(USER_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const logoutEverywhere = useCallback(async () => {
    await api.post('/auth/logout-all');
    logout();
  }, [logout]);

  const value = useMemo(
    () => ({ user, login, logout, replaceToken, logoutEverywhere, passwordChanged }),
    [user, login, logout, replaceToken, logoutEverywhere, passwordChanged],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}