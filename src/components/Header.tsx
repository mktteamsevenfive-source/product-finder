"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileSpreadsheet, LogOut, UserRound } from "lucide-react";
import { getCurrentUser, type CurrentUser } from "@/lib/client-auth";
import { useI18n } from "@/lib/i18n";
import { PreferenceToggles } from "@/components/PreferenceToggles";

export function Header() {
  const { t } = useI18n();
  const [user, setUser] = useState<CurrentUser | null>(null);

  useEffect(() => {
    const controller = new AbortController();

    getCurrentUser().then((data) => {
      if (!controller.signal.aborted) setUser(data);
    });

    return () => controller.abort();
  }, []);

  return (
    <header className="relative bg-[#0b3b31] border-b border-[#d8a85d]/20 text-white shadow-md overflow-hidden">
      {/* Subtle brass / emerald ambient background glow */}
      <div className="absolute -top-16 -left-16 w-72 h-72 bg-[#0c7255]/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-0 right-1/4 w-96 h-28 bg-[#d8a85d]/10 rounded-full blur-2xl pointer-events-none" />

      <div className="relative max-w-[1550px] mx-auto px-4 sm:px-6 py-4 sm:py-4.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          {/* Logo & Title */}
          <div className="flex items-center gap-3.5">
            <Link
              href="/"
              aria-label={t("header.home")}
              className="shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#d8a85d]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/logo/CI_logo_75_2026-01.avif"
                alt="Sevenfive Logo"
                className="h-12 sm:h-13 w-auto object-contain transition-transform hover:scale-105 select-none"
              />
            </Link>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
                  Sevenfive Product Finder
                </h1>
              </div>
              <p className="text-xs sm:text-sm text-[#e8f5ef]/80 mt-0.5 font-normal">
                {t("header.subtitle")}
              </p>
            </div>
          </div>

          {/* Right Status & Link */}
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-white/90">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-[12px] bg-white/5 border border-white/10 backdrop-blur-xs shadow-2xs">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#087443] opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[#087443]" />
              </span>
              <span className="font-semibold text-[#e8f5ef]">{t("header.catalog")}</span>
              <span className="text-white/30">|</span>
              <span className="text-[#d8a85d] font-mono text-[11px] font-bold">48K+ SKUs</span>
            </div>

            <Link
              href="/bulk-match"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[12px] bg-white/10 hover:bg-[#0c7255] transition-all border border-[#d8a85d]/30 text-white font-medium shadow-2xs hover:shadow-sm"
              title={t("header.bulkMatchTitle")}
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#d8a85d]" />
              <span className="hidden md:inline">{t("header.bulkMatch")}</span>
            </Link>

            <a
              href="https://www.sevenfive.co.th"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[12px] bg-white/10 hover:bg-[#0c7255] transition-all border border-[#d8a85d]/30 text-white font-medium shadow-2xs hover:shadow-sm"
            >
              <span>sevenfive.co.th</span>
              <ExternalLink className="w-3.5 h-3.5 text-[#d8a85d]" />
            </a>

            <PreferenceToggles />

            {user && (
              <div className="flex min-w-0 items-center gap-2 rounded-[12px] border border-white/15 bg-white/10 py-1 pl-2.5 pr-1 shadow-2xs">
                <UserRound className="h-4 w-4 shrink-0 text-[#d8a85d]" />
                <span className="max-w-36 truncate font-semibold text-white" title={user.email}>
                  {user.name || user.email.split("@")[0]}
                </span>
                <form action="/auth/signout" method="post">
                  <button
                    type="submit"
                    aria-label={t("header.signOut")}
                    title={t("header.signOut")}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white/70 transition hover:bg-white/10 hover:text-white"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </form>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
