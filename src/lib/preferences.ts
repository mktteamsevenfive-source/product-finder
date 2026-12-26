export type Lang = "th" | "en";
export type Theme = "light" | "dark";

export const LANG_COOKIE = "lang";
export const THEME_COOKIE = "theme";

// The EN/TH switch is parked until product content can be translated too.
// Set to true to bring back the toggle; the dictionaries in i18n.tsx are kept.
export const LANGUAGE_SWITCH_ENABLED = false;

export function parseLang(value: string | undefined): Lang {
  if (!LANGUAGE_SWITCH_ENABLED) return "th";
  return value === "en" ? "en" : "th";
}

export function parseTheme(value: string | undefined): Theme | null {
  return value === "light" || value === "dark" ? value : null;
}

// Runs before first paint so visitors without a saved theme follow their OS
// setting without a flash of the light theme.
export const themeInitScript = `(function(){try{if(!/(?:^|; )${THEME_COOKIE}=/.test(document.cookie)&&window.matchMedia("(prefers-color-scheme: dark)").matches){document.documentElement.classList.add("dark")}}catch(e){}})();`;
