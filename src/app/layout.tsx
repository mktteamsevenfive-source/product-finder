import type { Metadata } from "next";
import { cookies } from "next/headers";
import "@fontsource/plus-jakarta-sans/latin-400.css";
import "@fontsource/plus-jakarta-sans/latin-500.css";
import "@fontsource/plus-jakarta-sans/latin-600.css";
import "@fontsource/plus-jakarta-sans/latin-700.css";
import "@fontsource/plus-jakarta-sans/latin-800.css";
import "@fontsource/noto-sans-thai/thai-300.css";
import "@fontsource/noto-sans-thai/thai-400.css";
import "@fontsource/noto-sans-thai/thai-500.css";
import "@fontsource/noto-sans-thai/thai-600.css";
import "@fontsource/noto-sans-thai/thai-700.css";
import "@fontsource/noto-sans-thai/thai-800.css";
import "./globals.css";
import { I18nProvider } from "@/lib/i18n";
import { LANG_COOKIE, THEME_COOKIE, parseLang, parseTheme, themeInitScript } from "@/lib/preferences";

const metadataByLang = {
  th: {
    title: "Sevenfive Product Finder | ค้นหาสินค้าและสต็อกสินค้า Sevenfive",
    description: "ค้นหาสินค้า อุปกรณ์ และอะไหล่ Sevenfive พร้อมตรวจสอบสเปก สต็อกคงเหลือ และสต็อกแยกตามสาขา",
  },
  en: {
    title: "Sevenfive Product Finder | Search Sevenfive products and stock",
    description: "Search Sevenfive products, equipment and spare parts, and check specs, stock on hand and stock by branch.",
  },
};

export async function generateMetadata(): Promise<Metadata> {
  const lang = parseLang((await cookies()).get(LANG_COOKIE)?.value);
  return {
    ...metadataByLang[lang],
    icons: {
      icon: "/logo.png",
    },
  };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const lang = parseLang(cookieStore.get(LANG_COOKIE)?.value);
  const theme = parseTheme(cookieStore.get(THEME_COOKIE)?.value);

  return (
    <html lang={lang} className={`h-full antialiased${theme === "dark" ? " dark" : ""}`} suppressHydrationWarning>
      <head>
        {theme === null && <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />}
      </head>
      <body className="min-h-full flex flex-col font-sans bg-canvas text-ink antialiased selection:bg-[#0c7255]/20 selection:text-brand">
        <I18nProvider initialLang={lang}>{children}</I18nProvider>
      </body>
    </html>
  );
}
