"use client";

import { createContext, useContext } from "react";

export interface AuthUser {
  userId: string;
  nickname: string;
  telegramLinked?: boolean;
  telegramUsername?: string | null;
  // Системный админ (Telegram ID в ADMIN_TELEGRAM_IDS) — видит вкладку «Админка».
  isAdmin?: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  isLoading: boolean;
}

export const AuthContext = createContext<AuthContextType>({
  user: null,
  logout: async () => {},
  refresh: async () => {},
  isLoading: true,
});

export function useAuth() {
  return useContext(AuthContext);
}
