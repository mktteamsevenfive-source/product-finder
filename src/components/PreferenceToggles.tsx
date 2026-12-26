"use client";

import React, { useSyncExternalStore } from "react";
import { Languages, Moon, Sun } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { LANGUAGE_SWITCH_ENABLED, THEME_COOKIE, type Theme } from "@/lib/preferences";

function subscribeToTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

function readIsDark() {
  return document.documentElement.classList.contains("dark");
}

interface PreferenceTogglesProps {
  /** "header" sits on the dark green header; "surface" sits on page backgrounds. */
  variant?: "header" | "surface";
}

export function PreferenceToggles({ variant = "header" }: PreferenceTogglesProps) {
  const { lang, setLang, t } = useI18n();
  const isDark = useSyncExternalStore(subscribeToTheme, readIsDark, () => false);

  const toggleTheme = () => {
    const next: Theme = isDark ? "light" : "dark";
    document.documentElement.classList.toggle("dark", next === "dark");
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
  };

  const buttonClass =
    variant === "header"
      ? "inline-flex h-8 items-center justify-center gap-1 rounded-[12px] border border-[#d8a85d]/30 bg-white/10 px-2.5 text-white transition-all hover:bg-[#0c7255] shadow-2xs"
      : "inline-flex h-8 items-center justify-center gap-1 rounded-[12px] border border-line bg-surface px-2.5 text-ink transition-colors hover:border-brand hover:text-brand shadow-2xs";
  const iconClass = variant === "header" ? "h-3.5 w-3.5 text-[#d8a85d]" : "h-3.5 w-3.5";
  const themeLabel = isDark ? t("prefs.toLight") : t("prefs.toDark");

  return (
    <div className="flex items-center gap-1.5 text-xs">
      {LANGUAGE_SWITCH_ENABLED && <div
        role="group"
        aria-label={t("prefs.language")}
        className={
          variant === "header"
            ? "inline-flex h-8 items-center gap-0.5 rounded-[12px] border border-[#d8a85d]/30 bg-white/10 px-1 font-bold shadow-2xs"
            : "inline-flex h-8 items-center gap-0.5 rounded-[12px] border border-line bg-surface px-1 font-bold shadow-2xs"
        }
      >
        <Languages className={`${iconClass} mx-1`} />
        {(["th", "en"] as const).map((option) => (
          <button
            key={option}
            type="button"
            onClick={() => setLang(option)}
            aria-pressed={lang === option}
            className={`rounded-[8px] px-1.5 py-0.5 transition-colors ${
              lang === option
                ? variant === "header"
                  ? "bg-[#d8a85d] text-[#0b3b31]"
                  : "bg-[#0c7255] text-white"
                : variant === "header"
                  ? "text-white/60 hover:text-white"
                  : "text-muted hover:text-ink"
            }`}
          >
            {option.toUpperCase()}
          </button>
        ))}
      </div>}
      <button
        type="button"
        onClick={toggleTheme}
        className={buttonClass}
        aria-label={themeLabel}
        title={themeLabel}
      >
        {isDark ? <Sun className={iconClass} /> : <Moon className={iconClass} />}
      </button>
    </div>
  );
}
