"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/utils/supabase/client";
import { PreferenceToggles } from "@/components/PreferenceToggles";
import { useI18n, type MessageKey } from "@/lib/i18n";

const errorMessages: Record<string, MessageKey> = {
  invalid_link: "login.invalidLink",
  expired_link: "login.expiredLink",
  not_allowed: "login.notAllowed",
  oauth_failed: "login.oauthFailed",
};

function LoginForm() {
  const searchParams = useSearchParams();
  const { t } = useI18n();
  const [googleFailed, setGoogleFailed] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const callbackError = searchParams.get("error");

  async function signInWithGoogle() {
    setGoogleLoading(true);
    setGoogleFailed(false);

    const next = searchParams.get("next");
    const callbackUrl = new URL("/auth/confirm", window.location.origin);
    if (next?.startsWith("/") && !next.startsWith("//")) {
      callbackUrl.searchParams.set("next", next);
    }

    const supabase = createClient();
    const { error } = await supabase.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl.toString() },
    });

    if (error) {
      setGoogleFailed(true);
      setGoogleLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-canvas grid lg:grid-cols-[minmax(320px,0.9fr)_1.1fr]">
      <section className="relative flex items-center justify-center px-5 py-10 sm:px-10">
        <div className="absolute right-5 top-5 sm:right-10">
          <PreferenceToggles variant="surface" />
        </div>
        <div className="w-full max-w-md">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="Sevenfive" className="h-16 w-auto mb-10 object-contain" />
          <p className="text-xs font-bold uppercase text-brand">{t("login.internal")}</p>
          <h1 className="mt-2 text-3xl font-extrabold text-heading">{t("login.title")}</h1>
          <p className="mt-3 text-sm leading-6 text-ink-2">
            {t("login.description")}
          </p>

          <button
            type="button"
            onClick={signInWithGoogle}
            disabled={googleLoading}
            className="mt-8 inline-flex h-12 w-full items-center justify-center gap-3 rounded-md border border-line-strong bg-surface px-5 text-sm font-bold text-heading transition hover:border-brand hover:bg-surface-soft disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#4285f4] text-sm font-bold text-white" aria-hidden="true">G</span>
            {googleLoading ? t("login.connecting") : t("login.google")}
          </button>

          {(googleFailed || callbackError) && (
            <div className="mt-5 flex items-start gap-2 rounded-md border border-danger-line bg-danger-soft p-3 text-sm text-danger">
              <span>
                {googleFailed
                  ? t("login.oauthFailed")
                  : t(errorMessages[callbackError || ""] || "login.failed")}
              </span>
            </div>
          )}
        </div>
      </section>

      <section className="hidden bg-[#0b3b31] px-12 py-14 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="text-sm font-semibold text-accent">SEVENFIVE PRODUCT CATALOG</div>
        <div className="max-w-xl">
          <p className="text-4xl font-extrabold leading-tight">{t("login.heroTitle")}</p>
          <div className="mt-8 h-px w-24 bg-[#d8a85d]" />
          <p className="mt-8 text-base leading-7 text-[#d9e9e3]">{t("login.heroBody")}</p>
        </div>
        <div className="text-xs text-white/50">sevenfive.co.th</div>
      </section>
    </main>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-canvas" />}>
      <LoginForm />
    </Suspense>
  );
}
