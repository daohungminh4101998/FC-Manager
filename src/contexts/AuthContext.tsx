import React, { createContext, useContext, useState, useCallback, useEffect, useRef } from 'react';
import type { AuthUser, RegisterPayload } from '../types';
import { supabaseClient } from '../apis/common';
import { AccountBlockedError, authService } from '../services/authService';
import { useToast } from './ToastContext';

const STORAGE_KEY = 'fc_manager_auth';

function readStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    const user = raw ? (JSON.parse(raw) as AuthUser) : null;
    // Saved before Supabase Auth: there is no session behind it, so log in again.
    return user?.mustChangePassword === undefined ? null : user;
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
  login: (username: string, password: string) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  changePassword: (newPassword: string) => Promise<void>;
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

  // Sessions don't expire on their own, so re-read the account when the app
  // opens and whenever the tab is shown again. That is what makes locking an
  // admin or a team take effect for people who are already logged in.
  useEffect(() => {
    const refresh = async () => {
      const current = userRef.current;
      if (!current) return;

      try {
        const fresh = await authService.getSession();
        // Ignore the answer if the user logged out or switched account meanwhile.
        if (userRef.current?.id !== current.id) return;
        if (fresh.mustChangePassword && !current.mustChangePassword) {
          // An admin reset the password, which already ended this session on the server.
          throw new AccountBlockedError('Mật khẩu của bạn đã được đặt lại, vui lòng đăng nhập bằng mật khẩu tạm');
        }
        if (JSON.stringify(fresh) !== JSON.stringify(userRef.current)) persist(fresh);
      } catch (err) {
        if (userRef.current?.id !== current.id) return;
        if (err instanceof AccountBlockedError) {
          persist(null);
          void authService.logout();
          addToast(err.message, 'error');
        }
        // Otherwise it's a network hiccup — stay logged in.
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') refresh();
    };

    // A logout cut short by closing the page leaves the Supabase session behind: clear it.
    if (!userRef.current) void authService.logout();
    refresh();
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [persist, addToast]);

  // Supabase ended the session by itself, e.g. an admin reset this account's password.
  // Our own logout() has already cleared the user by the time this fires.
  useEffect(() => {
    const { data } = supabaseClient.auth.onAuthStateChange((event) => {
      if (event !== 'SIGNED_OUT' || !userRef.current) return;
      persist(null);
      addToast('Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại', 'error');
    });
    return () => data.subscription.unsubscribe();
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

  const changePassword = useCallback(async (newPassword: string) => {
    const current = userRef.current;
    if (!current) return;
    persist(await authService.changePassword(current.username, newPassword));
  }, [persist]);

  const logout = useCallback(() => {
    persist(null);
    void authService.logout();
  }, [persist]);

  const isSuperAdmin = user?.role === 'SuperAdmin';

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isAdmin: isSuperAdmin || user?.role === 'Admin',
        isSuperAdmin,
        login,
        register,
        changePassword,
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
