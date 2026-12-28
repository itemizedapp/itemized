import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trans, useTranslation } from "react-i18next";
import { AlertTriangle, Bell, BellRing, HelpCircle, Send, Smartphone, Trash2 } from "lucide-react";
import {
  apiFetch,
  NotificationConfig,
  NotificationDeliveryResult,
  NotificationPreferences,
  NotificationTarget,
} from "../api";
import i18n from "../i18n";
import { useHelp } from "./HelpContext";
import { withBase } from "../basePath";
import { formatLocalDateISO } from "../utils/dueDate";
import { LEARN_MORE_CLASS } from "./settings/styles";

interface NotificationsCardProps {
  demoMode?: boolean;
  authMode?: "local" | "home_assistant";
  onFlash: (msg: string) => void;
  onError: (msg: string) => void;
}

const CARD_CLASS =
  "space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900/60 dark:shadow-none";
const INPUT_CLASS =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-600 focus:outline-none disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-white";

const ALL_WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;
const DISPLAY_WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const;

function getWeekdayLabels(locale: string): Array<{ day: number; narrow: string; long: string }> {
  const narrowFmt = new Intl.DateTimeFormat(locale || "en", { weekday: "narrow", timeZone: "UTC" });
  const longFmt = new Intl.DateTimeFormat(locale || "en", { weekday: "long", timeZone: "UTC" });
  return DISPLAY_WEEKDAYS.map((day) => {
    const ref = new Date(Date.UTC(2023, 0, 1 + day));
    return {
      day,
      narrow: narrowFmt.format(ref),
      long: longFmt.format(ref),
    };
  });
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function arrayBufferToBase64Url(buf: ArrayBuffer | null): string {
  if (!buf) return "";
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256Hex(value: string): Promise<string | null> {
  if (!value || typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) {
    return null;
  }
  const encoded = new TextEncoder().encode(value);
  const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function detectPushEnvironment(): {
  isSecureContext: boolean;
  isIOSNeedsHomeScreen: boolean;
  isSupported: boolean;
  defaultLabel: string;
} {
  const ua = typeof navigator !== "undefined" ? navigator.userAgent || "" : "";
  const isIOS = /iPad|iPhone|iPod/i.test(ua) || (ua.includes("Mac") && typeof document !== "undefined" && "ontouchend" in document);
  const isStandalone =
    (typeof window !== "undefined" && window.matchMedia?.("(display-mode: standalone)").matches) ||
    (typeof navigator !== "undefined" && Boolean((navigator as Navigator & { standalone?: boolean }).standalone));
  const isSecureContext = typeof window !== "undefined" ? window.isSecureContext !== false : true;
  const hasPushAPIs =
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof window !== "undefined" &&
    "PushManager" in window &&
    "Notification" in window;

  const isIOSNeedsHomeScreen = isIOS && !isStandalone && !hasPushAPIs;

  let defaultLabel = i18n.t("notifications.deviceLabels.webBrowser");
  if (/iPhone/i.test(ua)) defaultLabel = i18n.t("notifications.deviceLabels.iphone");
  else if (/iPad/i.test(ua)) defaultLabel = i18n.t("notifications.deviceLabels.ipad");
  else if (/Android/i.test(ua)) defaultLabel = i18n.t("notifications.deviceLabels.androidDevice");
  else if (/Mac/i.test(ua)) defaultLabel = i18n.t("notifications.deviceLabels.macBrowser");
  else if (/Windows/i.test(ua)) defaultLabel = i18n.t("notifications.deviceLabels.windowsBrowser");
  else if (/Linux/i.test(ua)) defaultLabel = i18n.t("notifications.deviceLabels.linuxBrowser");

  return {
    isSecureContext,
    isIOSNeedsHomeScreen,
    isSupported: isSecureContext && hasPushAPIs,
    defaultLabel,
  };
}

export const NotificationsCard: React.FC<NotificationsCardProps> = ({
  demoMode = false,
  authMode = "local",
  onFlash,
  onError,
}) => {
  const qc = useQueryClient();
  const { t } = useTranslation();
  const { openHelpForScreen } = useHelp();
  const env = detectPushEnvironment();

  const { data: config } = useQuery({
    queryKey: ["notifications-config"],
    queryFn: () => apiFetch<NotificationConfig>("/api/notifications/config"),
    enabled: !demoMode,
  });

  const { data: prefs } = useQuery({
    queryKey: ["notifications-preferences"],
    queryFn: () => apiFetch<NotificationPreferences>("/api/notifications/preferences"),
    enabled: !demoMode,
  });

  const { data: targetsData } = useQuery({
    queryKey: ["notifications-targets"],
    queryFn: () => apiFetch<{ targets: NotificationTarget[] }>("/api/notifications/targets"),
    enabled: !demoMode,
  });

  const [expirationEnabled, setExpirationEnabled] = useState(false);
  const [expirationTime, setExpirationTime] = useState("08:30");
  const [expirationDays, setExpirationDays] = useState<number[]>([...ALL_WEEKDAYS]);
  const [shoppingListEnabled, setShoppingListEnabled] = useState(false);
  const [shoppingListTime, setShoppingListTime] = useState("08:30");
  const [shoppingListDays, setShoppingListDays] = useState<number[]>([...ALL_WEEKDAYS]);
  const [enrolling, setEnrolling] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [testing, setTesting] = useState(false);
  const [localEndpointHash, setLocalEndpointHash] = useState<string | null>(null);

  const weekdayLabels = getWeekdayLabels(i18n.language);

  useEffect(() => {
    if (!prefs) return;
    setExpirationEnabled(prefs.expiration_enabled);
    setExpirationTime(prefs.expiration_digest_time || "08:30");
    setExpirationDays(Array.isArray(prefs.expiration_days) ? [...prefs.expiration_days] : [...ALL_WEEKDAYS]);
    setShoppingListEnabled(prefs.shopping_list_enabled);
    setShoppingListTime(prefs.shopping_list_digest_time || "08:30");
    setShoppingListDays(Array.isArray(prefs.shopping_list_days) ? [...prefs.shopping_list_days] : [...ALL_WEEKDAYS]);
  }, [prefs]);

  useEffect(() => {
    if (demoMode || !env.isSupported) {
      setLocalEndpointHash(null);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const registration = await navigator.serviceWorker.getRegistration(withBase("/"));
        const subscription = await registration?.pushManager?.getSubscription();
        if (!subscription?.endpoint) {
          if (!cancelled) setLocalEndpointHash(null);
          return;
        }
        const hash = await sha256Hex(subscription.endpoint);
        if (!cancelled) setLocalEndpointHash(hash);
      } catch {
        if (!cancelled) setLocalEndpointHash(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [demoMode, env.isSupported]);

  const targets = targetsData?.targets || [];
  const thisDeviceEnrolled = Boolean(localEndpointHash && targets.some((target) => target.dedupe_key === localEndpointHash));
  const showNoDevicesWarning =
    !demoMode && targetsData !== undefined && targets.length === 0 && (expirationEnabled || shoppingListEnabled);
  const serverTimezone = prefs?.timezone || config?.timezone || t("notifications.timezoneLocal");

  const handleEnrollDevice = async () => {
    if (demoMode || enrolling || !env.isSupported) return;
    setEnrolling(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        onError(t("notifications.permissionDenied"));
        return;
      }

      const vapidKey =
        config?.vapid_public_key || (await apiFetch<NotificationConfig>("/api/notifications/config")).vapid_public_key;
      if (!vapidKey) {
        onError(t("notifications.notConfigured"));
        return;
      }

      const registration =
        (await navigator.serviceWorker.getRegistration(withBase("/"))) ||
        (await navigator.serviceWorker.register(withBase("/sw.js"), { scope: withBase("/") }));
      await navigator.serviceWorker.ready;

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
        });
      }

      const p256dh = arrayBufferToBase64Url(subscription.getKey("p256dh"));
      const auth = arrayBufferToBase64Url(subscription.getKey("auth"));

      const enrolled = await apiFetch<NotificationTarget>("/api/notifications/targets", {
        method: "POST",
        body: JSON.stringify({
          channel: "web_push",
          label: env.defaultLabel,
          endpoint: subscription.endpoint,
          p256dh,
          auth,
        }),
      });
      if (enrolled.dedupe_key) {
        setLocalEndpointHash(enrolled.dedupe_key);
      } else {
        const hash = await sha256Hex(subscription.endpoint);
        if (hash) setLocalEndpointHash(hash);
      }
      void qc.invalidateQueries({ queryKey: ["notifications-targets"] });
      onFlash(t("notifications.enabledOnDevice", { label: env.defaultLabel }));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("notifications.enableError"));
    } finally {
      setEnrolling(false);
    }
  };

  const handleRemoveTarget = async (target: NotificationTarget) => {
    if (demoMode) return;
    try {
      await apiFetch(`/api/notifications/targets/${target.id}`, { method: "DELETE" });
      void qc.invalidateQueries({ queryKey: ["notifications-targets"] });
      onFlash(t("notifications.removedTarget", { label: target.label || t("notifications.defaultDeviceName") }));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("notifications.removeError"));
    }
  };

  const handleSendTest = async () => {
    if (demoMode || testing) return;
    setTesting(true);
    try {
      const res = await apiFetch<NotificationDeliveryResult>("/api/notifications/test", { method: "POST" });
      void qc.invalidateQueries({ queryKey: ["notifications-targets"] });
      if (res.sent > 0) {
        onFlash(t("notifications.testSent", { count: res.sent }));
      } else {
        onError(t("notifications.testFailedDetails", { failed: res.failed, pruned: res.pruned }));
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : t("notifications.testError"));
    } finally {
      setTesting(false);
    }
  };

  const handleToggleDigest = (
    checked: boolean,
    days: number[],
    setEnabled: (v: boolean) => void,
    setDays: (v: number[]) => void
  ) => {
    if (checked) {
      setEnabled(true);
      if (days.length === 0) {
        setDays([...ALL_WEEKDAYS]);
      }
    } else {
      setEnabled(false);
    }
  };

  const handleToggleDay = (
    day: number,
    days: number[],
    setEnabled: (v: boolean) => void,
    setDays: (v: number[]) => void
  ) => {
    const nextDays = days.includes(day) ? days.filter((d) => d !== day) : [...days, day].sort((a, b) => a - b);
    setDays(nextDays);
    setEnabled(nextDays.length > 0);
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (demoMode || savingPrefs) return;
    setSavingPrefs(true);
    try {
      await apiFetch<NotificationPreferences>("/api/notifications/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          expiration_enabled: expirationEnabled,
          expiration_digest_time: expirationTime,
          expiration_days: expirationDays,
          shopping_list_enabled: shoppingListEnabled,
          shopping_list_digest_time: shoppingListTime,
          shopping_list_days: shoppingListDays,
        }),
      });
      void qc.invalidateQueries({ queryKey: ["notifications-preferences"] });
      onFlash(t("notifications.preferencesSaved"));
    } catch (err) {
      onError(err instanceof Error ? err.message : t("notifications.preferencesSaveError"));
    } finally {
      setSavingPrefs(false);
    }
  };

  return (
    <section className={CARD_CLASS}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">{t("notifications.title")}</h2>
            <button
              type="button"
              data-help-screen="settings/notifications"
              onClick={() => openHelpForScreen("settings/notifications")}
              className={LEARN_MORE_CLASS}
            >
              <HelpCircle className="h-3.5 w-3.5" /> {t("common.learnMore")}
            </button>
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {t("notifications.description")}
          </p>
        </div>
        {demoMode && <span className="text-xs text-amber-700 dark:text-amber-300">{t("settings.disabledInDemoMode")}</span>}
      </div>

      {!demoMode && authMode === "home_assistant" && (
        <div
          role="note"
          data-testid="ha-notifications-notice"
          className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-950 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-200"
        >
          <Trans
            i18nKey="notifications.haIngressNotice"
            components={{ strong: <strong /> }}
          />
        </div>
      )}

      {!demoMode && !env.isSecureContext && (
        <div
          role="note"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
        >
          {t("notifications.httpsRequiredNotice")}
        </div>
      )}

      {!demoMode && env.isSecureContext && env.isIOSNeedsHomeScreen && (
        <div
          role="note"
          className="rounded-xl border border-indigo-200 bg-indigo-50 px-3.5 py-2.5 text-xs text-indigo-900 dark:border-indigo-500/40 dark:bg-indigo-500/10 dark:text-indigo-200"
        >
          <Trans
            i18nKey="notifications.iosInstallNotice"
            components={{ strong: <strong /> }}
          />
        </div>
      )}

      {!demoMode && env.isSecureContext && !env.isIOSNeedsHomeScreen && !env.isSupported && (
        <div
          role="note"
          className="rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300"
        >
          {t("notifications.unsupportedBrowserNotice")}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2.5">
        {!thisDeviceEnrolled && (
          <button
            type="button"
            disabled={demoMode || !env.isSupported || enrolling}
            onClick={() => void handleEnrollDevice()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 dark:hover:bg-indigo-500"
          >
            <BellRing className="h-3.5 w-3.5" />
            {enrolling ? t("notifications.enabling") : t("notifications.enableOnDevice")}
          </button>
        )}

        <button
          type="button"
          disabled={demoMode || targets.length === 0 || testing}
          onClick={() => void handleSendTest()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          <Send className="h-3.5 w-3.5" />
          {testing ? t("notifications.sending") : t("notifications.sendTest")}
        </button>
      </div>

      {!demoMode && (
        <div className="divide-y divide-slate-200 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {targets.length === 0 ? (
            <div className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">{t("notifications.noDevices")}</div>
          ) : (
            targets.map((target) => (
              <div key={target.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Smartphone className="h-4 w-4 shrink-0 text-slate-400" />
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white">{target.label || t("notifications.defaultTargetLabel")}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {target.last_used_at
                        ? t("notifications.targetAddedWithLastSent", {
                            date: formatLocalDateISO(target.created_at),
                            lastSent: formatLocalDateISO(target.last_used_at),
                          })
                        : t("notifications.targetAdded", { date: formatLocalDateISO(target.created_at) })}
                    </div>
                    {target.last_error && (
                      <div className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">{target.last_error}</div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoveTarget(target)}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:border-rose-300 hover:text-rose-700 dark:border-slate-700 dark:text-slate-300 dark:hover:border-rose-500/50 dark:hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {t("common.remove")}
                </button>
              </div>
            ))
          )}
        </div>
      )}

      <form onSubmit={handleSavePreferences} className="space-y-3 border-t border-slate-200 pt-4 dark:border-slate-800">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          <Bell className="h-3.5 w-3.5" />
          {t("notifications.digestSectionTitle")}
        </div>

        {showNoDevicesWarning && (
          <div
            role="alert"
            data-testid="no-devices-warning"
            className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <Trans i18nKey="notifications.noDevicesWarning" components={{ strong: <strong /> }} />
            </span>
          </div>
        )}

        <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
          <label className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              disabled={demoMode}
              checked={expirationEnabled}
              onChange={(e) => handleToggleDigest(e.target.checked, expirationDays, setExpirationEnabled, setExpirationDays)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              <span className="font-medium">{t("notifications.expiringTitle")}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {t("notifications.expiringDescription")}
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2.5 pl-6">
            <div
              role="group"
              aria-label={t("notifications.expiringDaysLabel")}
              className="flex flex-wrap items-center gap-1"
            >
              {weekdayLabels.map(({ day, narrow, long }) => {
                const selected = expirationDays.includes(day);
                const active = expirationEnabled && selected;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={demoMode}
                    aria-pressed={selected}
                    aria-label={long}
                    title={long}
                    onClick={() => handleToggleDay(day, expirationDays, setExpirationEnabled, setExpirationDays)}
                    className={`h-8 w-8 rounded-full border text-xs font-semibold transition-colors disabled:opacity-50 ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700 dark:border-indigo-500 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                        : selected
                          ? "border-slate-300 bg-slate-100 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:border-slate-600"
                    }`}
                  >
                    {narrow}
                  </button>
                );
              })}
            </div>
            <div>
              <label htmlFor="expiration-digest-time" className="sr-only">
                {t("notifications.expiringSendTime")}
              </label>
              <input
                id="expiration-digest-time"
                type="time"
                disabled={demoMode}
                value={expirationTime}
                onChange={(e) => setExpirationTime(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
          <label className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              disabled={demoMode}
              checked={shoppingListEnabled}
              onChange={(e) =>
                handleToggleDigest(e.target.checked, shoppingListDays, setShoppingListEnabled, setShoppingListDays)
              }
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>
              <span className="font-medium">{t("notifications.shoppingListTitle")}</span>
              <span className="block text-xs text-slate-500 dark:text-slate-400">
                {t("notifications.shoppingListDescription")}
              </span>
            </span>
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2.5 pl-6">
            <div
              role="group"
              aria-label={t("notifications.shoppingListDaysLabel")}
              className="flex flex-wrap items-center gap-1"
            >
              {weekdayLabels.map(({ day, narrow, long }) => {
                const selected = shoppingListDays.includes(day);
                const active = shoppingListEnabled && selected;
                return (
                  <button
                    key={day}
                    type="button"
                    disabled={demoMode}
                    aria-pressed={selected}
                    aria-label={long}
                    title={long}
                    onClick={() => handleToggleDay(day, shoppingListDays, setShoppingListEnabled, setShoppingListDays)}
                    className={`h-8 w-8 rounded-full border text-xs font-semibold transition-colors disabled:opacity-50 ${
                      active
                        ? "border-indigo-600 bg-indigo-600 text-white hover:bg-indigo-700 dark:border-indigo-500 dark:bg-indigo-600 dark:hover:bg-indigo-500"
                        : selected
                          ? "border-slate-300 bg-slate-100 text-slate-600 hover:border-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                          : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400 dark:hover:border-slate-600"
                    }`}
                  >
                    {narrow}
                  </button>
                );
              })}
            </div>
            <div>
              <label htmlFor="shopping-list-digest-time" className="sr-only">
                {t("notifications.shoppingListSendTime")}
              </label>
              <input
                id="shopping-list-digest-time"
                type="time"
                disabled={demoMode}
                value={shoppingListTime}
                onChange={(e) => setShoppingListTime(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {t("notifications.serverTimezone", { timezone: serverTimezone })}
          </p>
          <button
            type="submit"
            disabled={demoMode || savingPrefs}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-indigo-600 dark:hover:bg-indigo-500"
          >
            {savingPrefs ? t("common.saving") : t("notifications.saveDigestPreferences")}
          </button>
        </div>
      </form>
    </section>
  );
};
