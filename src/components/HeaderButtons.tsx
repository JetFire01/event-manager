"use client";

import { useTheme, ThemePref } from "@/components/ThemeProvider";
import { useAuth } from "@/hooks/useAuth";
import { useLang, t } from "@/lib/i18n";

const btn =
  "px-2 py-1 rounded-[8px] bg-surface text-text-secondary hover:text-text-primary transition-colors";

const NEXT_PREF: Record<ThemePref, ThemePref> = { system: "light", light: "dark", dark: "system" };
const ICON: Record<ThemePref, string> = { system: "◐", light: "\u{2600}", dark: "\u{263D}" };

// Переключатель темы: как в системе → светлая → тёмная → как в системе.
export function ThemeToggle() {
  const { pref, setPref } = useTheme();
  const { lang } = useLang();
  const title = t(`theme.${pref}` as "theme.system", lang);
  return (
    <button
      onClick={() => setPref(NEXT_PREF[pref])}
      className={`${btn} text-base`}
      title={title}
      aria-label={title}
      suppressHydrationWarning
    >
      {ICON[pref]}
    </button>
  );
}

export function LogoutButton({ onLoggedOut }: { onLoggedOut?: () => void }) {
  const { user, logout } = useAuth();
  const { lang } = useLang();
  if (!user) return null;
  return (
    <button
      onClick={async () => {
        await logout();
        onLoggedOut?.();
      }}
      className={`${btn} text-xs font-medium`}
      title={`${t("auth.logout", lang)} (${user.nickname})`}
    >
      {t("auth.logout", lang)}
    </button>
  );
}
