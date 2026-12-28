import React, { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { Bell, KeyRound, Printer, ShieldCheck, SlidersHorizontal, Sparkles, User as UserIcon, Users } from "lucide-react";
import { apiFetch, AppSettings, User } from "../api";
import { NotificationsCard } from "../components/NotificationsCard";
import { SectionNavGroup, SectionNavItem, SectionNavLayout } from "../components/SectionNavLayout";
import { SsoLinkCard } from "../components/settings/SsoLinkCard";
import { AccountPreferencesPanel } from "../components/settings/AccountPreferencesPanel";
import { AiClassificationPanel } from "../components/settings/AiClassificationPanel";
import { ApiTokensPanel } from "../components/settings/ApiTokensPanel";
import { GeneralSettingsPanel } from "../components/settings/GeneralSettingsPanel";
import { LabelPrintingPanel } from "../components/settings/LabelPrintingPanel";
import { OAuthClientsPanel } from "../components/settings/OAuthClientsPanel";
import { UsersSsoPanel } from "../components/settings/UsersSsoPanel";

export type SettingsTabId =
  | "account"
  | "notifications"
  | "api-tokens"
  | "oauth-clients"
  | "general"
  | "users-sso"
  | "ai"
  | "printing";

const PERSONAL_ITEMS: Array<{
  id: SettingsTabId;
  labelKey: "settings.tabs.account" | "settings.tabs.notifications" | "settings.tabs.apiTokens" | "settings.tabs.oauthClients";
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "account", labelKey: "settings.tabs.account", icon: UserIcon },
  { id: "notifications", labelKey: "settings.tabs.notifications", icon: Bell },
  { id: "api-tokens", labelKey: "settings.tabs.apiTokens", icon: KeyRound },
  { id: "oauth-clients", labelKey: "settings.tabs.oauthClients", icon: ShieldCheck },
];

const ADMIN_ITEMS: Array<{
  id: SettingsTabId;
  labelKey: "settings.tabs.general" | "settings.tabs.usersSso" | "settings.tabs.ai" | "settings.tabs.printing";
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "general", labelKey: "settings.tabs.general", icon: SlidersHorizontal },
  { id: "users-sso", labelKey: "settings.tabs.usersSso", icon: Users },
  { id: "ai", labelKey: "settings.tabs.ai", icon: Sparkles },
  { id: "printing", labelKey: "settings.tabs.printing", icon: Printer },
];

interface SettingsPageProps {
  user: User;
  demoMode?: boolean;
  authMode?: "local" | "home_assistant";
  haAppSlug?: string;
  mcpOauthEnabled?: boolean;
}

export const SettingsPage: React.FC<SettingsPageProps> = ({ user, demoMode = false, authMode = "local", haAppSlug, mcpOauthEnabled = false }) => {
  const { t } = useTranslation();
  const isAdmin = user.role === "admin";
  const [searchParams, setSearchParams] = useSearchParams();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const navGroups: SectionNavGroup[] = useMemo(() => {
    const personalItems: SectionNavItem[] = PERSONAL_ITEMS.filter(
      (item) => item.id !== "oauth-clients" || mcpOauthEnabled
    ).map((item) => ({
      id: item.id,
      label: t(item.labelKey),
      icon: item.icon,
    }));
    const groups: SectionNavGroup[] = [{ id: "personal", label: t("settings.groups.personal"), items: personalItems }];
    if (isAdmin) {
      const adminItems: SectionNavItem[] = ADMIN_ITEMS.map((item) => ({
        id: item.id,
        label: t(item.labelKey),
        icon: item.icon,
      }));
      groups.push({ id: "admin", label: t("settings.groups.admin"), items: adminItems });
    }
    return groups;
  }, [isAdmin, mcpOauthEnabled, t]);

  const visibleTabIds = useMemo(
    () => new Set(navGroups.flatMap((g) => g.items.map((item) => item.id))),
    [navGroups]
  );

  const requestedTab = searchParams.get("tab") as SettingsTabId | null;
  const activeTab: SettingsTabId =
    requestedTab && visibleTabIds.has(requestedTab) ? requestedTab : "account";

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: () => apiFetch<AppSettings>("/api/settings"),
    enabled: isAdmin,
  });

  const flash = (msg: string) => {
    setError(null);
    setNotice(msg);
  };

  const reportError = (msg: string) => {
    setNotice(null);
    setError(msg);
  };

  const selectTab = (tabId: string) => {
    setNotice(null);
    setError(null);
    const next = new URLSearchParams(searchParams);
    if (tabId === "account") {
      next.delete("tab");
    } else {
      next.set("tab", tabId);
    }
    setSearchParams(next);
  };

  return (
    <SectionNavLayout
      groups={navGroups}
      activeId={activeTab}
      onSelect={selectTab}
      navAriaLabel={t("settings.navAriaLabel")}
      mobileSelectLabel={t("settings.mobileSelectLabel")}
    >
      {demoMode && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
          {t("settings.demoBanner")}
        </div>
      )}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-sm text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/15 dark:text-rose-200">
          {error}
        </div>
      )}

      {activeTab === "account" && (
        <>
          <AccountPreferencesPanel user={user} demoMode={demoMode} authMode={authMode} onFlash={flash} onError={reportError} />
          <SsoLinkCard user={user} demoMode={demoMode} onError={reportError} />
        </>
      )}

      {activeTab === "notifications" && (
        <NotificationsCard demoMode={demoMode} authMode={authMode} onFlash={flash} onError={reportError} />
      )}

      {activeTab === "api-tokens" && (
        <ApiTokensPanel demoMode={demoMode} authMode={authMode} haAppSlug={haAppSlug} onFlash={flash} onError={reportError} />
      )}

      {activeTab === "oauth-clients" && mcpOauthEnabled && (
        <OAuthClientsPanel demoMode={demoMode} onFlash={flash} onError={reportError} />
      )}

      {isAdmin && activeTab === "general" && (
        <GeneralSettingsPanel settings={settings} demoMode={demoMode} onFlash={flash} onError={reportError} />
      )}

      {isAdmin && activeTab === "users-sso" && (
        <UsersSsoPanel user={user} settings={settings} demoMode={demoMode} authMode={authMode} mcpOauthEnabled={mcpOauthEnabled} onFlash={flash} onError={reportError} />
      )}

      {isAdmin && activeTab === "ai" && (
        <AiClassificationPanel settings={settings} demoMode={demoMode} onFlash={flash} onError={reportError} />
      )}

      {isAdmin && activeTab === "printing" && (
        <LabelPrintingPanel settings={settings} demoMode={demoMode} onFlash={flash} onError={reportError} />
      )}
    </SectionNavLayout>
  );
};
