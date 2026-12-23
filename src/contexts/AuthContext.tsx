import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { AuthUser, RegisterPayload } from '../types';
import { AccountBlockedError, authService } from '../services/authService';
import { useToast } from './ToastContext';

const STORAGE_KEY = 'fc_manager_auth';

function readStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as AuthUser) : null;
  } catch {
    return null;
  }
}

interface AuthContextValue {
  user: AuthUser | null;
  isAuthenticated: boolean;
  /** Can manage the current team: the team's own Admin, or the SuperAdmin. */
  isAdmin: boolean;
  isSuperAdmin: boolean;
  /** False while a session saved before multi-team support is being upgraded. */
  isReady: boolean;
  login: (username: string, password: string) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { addToast } = useToast();
  const [user, setUser] = useState<AuthUser | null>(() => readStoredUser());
  const userRef = useRef(user);

  const persist = useCallback((nextUser: AuthUser | null) => {
    userRef.current = nextUser;
    setUser(nextUser);
    if (nextUser) {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(nextUser));
    } else {
      localStorage.removeItem(STORAGE_KEY);
    }
  }, []);

  // Sessions never expire on their own, so re-read the account when the app
  // opens and whenever the tab is shown again. That is what makes locking an
  // admin or a team take effect for people who are already logged in.
  useEffect(() => {
    const refresh = async () => {
      const current = userRef.current;
      if (!current) return;

      try {
        const fresh = await authService.getSession(current.id);
        // Ignore the answer if the user logged out or switched account meanwhile.
        if (userRef.current?.id !== current.id) return;
        if (JSON.stringify(fresh) !== JSON.stringify(userRef.current)) persist(fresh);
      } catch (err) {
        if (userRef.current?.id !== current.id) return;
        if (err instanceof AccountBlockedError) {
          persist(null);
          addToast(err.message, 'error');
        } else if (current.teamId === undefined) {
          // Pre-multi-team session and no server to upgrade it: it can't be used
          // yet, but keep it stored so the next reload can try again.
          userRef.current = null;
          setUser(null);
          addToast('Không thể kết nối máy chủ. Vui lòng thử lại!', 'error');
        }
        // Otherwise it's a network hiccup — stay logged in.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    refresh();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [persist, addToast]);

  const login = useCallback(async (username: string, password: string) => {
    const result = await authService.login(username, password);
    if (!result) throw new Error('Sai tên đăng nhập hoặc mật khẩu');
    persist(result);
    return result;
  }, [persist]);

  const register = useCallback(async (payload: RegisterPayload) => {
    const result = await authService.register(payload);
    persist(result);
    return result;
  }, [persist]);

  const logout = useCallback(() => {
    persist(null);
  }, [persist]);

  const isSuperAdmin = user?.role === 'SuperAdmin';

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isAdmin: isSuperAdmin || user?.role === 'Admin',
        isSuperAdmin,
        isReady: !user || user.teamId !== undefined,
        login,
        register,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextValue => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
};
