import React, { Suspense, useEffect } from "react";
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { apiFetch, AuthStatus } from "./api";
import { appBasePath } from "./basePath";
import { useHomeAssistantPanel } from "./hooks/useHomeAssistantPanel";
import { HelpProvider } from "./components/HelpContext";
import { Layout } from "./components/Layout";
import { LanguageProvider, useLanguage } from "./components/LanguageContext";
import { ThemeProvider, useTheme } from "./components/ThemeContext";
import { normalizeLanguagePreference } from "./i18n/languages";
import { AuthPage } from "./pages/AuthPage";
import { OAuthConsentPage } from "./pages/OAuthConsentPage";
import { ProductsPage } from "./pages/ProductsPage";
import { ProductFormPage } from "./pages/ProductFormPage";
import { ProductDetailPage } from "./pages/ProductDetailPage";
import { SearchPage } from "./pages/SearchPage";
import { CategoriesPage, LocationDetailPage, LocationsPage } from "./pages/TaxonomyPages";
import { SettingsPage } from "./pages/SettingsPage";
import { QrActionPage } from "./pages/QrActionPage";
import { PairPage } from "./pages/PairPage";
import { ShoppingPage } from "./pages/ShoppingPage";
import { StoreLayoutsPage } from "./pages/StoreLayoutsPage";

const LazyHelpPage = React.lazy(() => import("./pages/HelpPage"));

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 15_000 } },
});

export interface AppRoutesProps {
  onOidcRedirect?: (url: string) => void;
}

export const AppRoutes: React.FC<AppRoutesProps> = ({ onOidcRedirect }) => {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { setPreference, setExternalDark } = useTheme();
  const { setPreference: setLanguagePreference, setInstanceDefault } = useLanguage();
  const { data: authStatus, isLoading } = useQuery({
    queryKey: ["auth-status"],
    queryFn: () => apiFetch<AuthStatus>("/api/auth/status"),
  });

  const embeddedInHomeAssistant =
    typeof window !== "undefined" &&
    window.parent !== window &&
    (authStatus?.auth_mode === "home_assistant" || appBasePath.startsWith("/api/hassio_ingress/"));
  useHomeAssistantPanel(embeddedInHomeAssistant, setExternalDark);

  useEffect(() => {
    const userTheme = authStatus?.user?.theme;
    if (userTheme && !authStatus?.demo_mode) {
      setPreference(userTheme);
    }
  }, [authStatus?.user?.theme, authStatus?.demo_mode, setPreference]);

  useEffect(() => {
    if (!authStatus) return;
    setInstanceDefault(normalizeLanguagePreference(authStatus.default_language));
    if (authStatus.demo_mode) {
      return;
    }
    if (authStatus.user) {
      setLanguagePreference(normalizeLanguagePreference(authStatus.user.language));
    } else {
      setLanguagePreference("");
    }
  }, [authStatus, setInstanceDefault, setLanguagePreference]);

  if (isLoading || !authStatus) {
    return <div className="flex h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-slate-950 dark:text-slate-400">{t("common.loading")}</div>;
  }

  if (!authStatus.user) {
    return (
      <AuthPage
        initialized={authStatus.initialized}
        oidcEnabled={authStatus.oidc_enabled}
        oidcForce={authStatus.oidc_force}
        authMode={authStatus.auth_mode}
        onAuthenticated={() => void qc.invalidateQueries({ queryKey: ["auth-status"] })}
        onOidcRedirect={onOidcRedirect}
      />
    );
  }

  const demoMode = Boolean(authStatus.demo_mode);
  const demoResetAt = authStatus.demo_reset_at;
  const authMode = authStatus.auth_mode === "home_assistant" ? "home_assistant" : "local";
  const updateAvailable = authStatus.update_available ?? null;

  const handleLogout = async () => {
    try {
      await apiFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Proceed with client-side cleanup and re-verify auth status with the server.
    } finally {
      await qc.cancelQueries();
      qc.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth-status" });
      qc.setQueryData<AuthStatus>(["auth-status"], (prev) => (prev ? { ...prev, user: null } : prev));
      navigate("/", { replace: true });
      void qc.invalidateQueries({ queryKey: ["auth-status"] });
    }
  };

  return (
    <Routes>
      <Route path="/oauth/consent" element={<OAuthConsentPage />} />
      <Route path="/" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.inventory")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><ProductsPage /></Layout>} />
      <Route path="/search" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.search")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><SearchPage /></Layout>} />
      <Route path="/shopping" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.shopping")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><ShoppingPage /></Layout>} />
      <Route path="/shopping/stores" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.stores")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><StoreLayoutsPage /></Layout>} />
      <Route path="/shopping/:id" element={<Navigate to="/shopping" replace />} />
      <Route path="/products/new" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.newProduct")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><ProductFormPage /></Layout>} />
      <Route path="/products/:id" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.product")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><ProductDetailPage /></Layout>} />
      <Route path="/products/:id/edit" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.editProduct")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><ProductFormPage /></Layout>} />
      <Route path="/categories" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.categories")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><CategoriesPage /></Layout>} />
      <Route path="/locations" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.locations")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><LocationsPage /></Layout>} />
      <Route path="/locations/:id" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.location")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><LocationDetailPage /></Layout>} />
      <Route path="/go/:kind/:id" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.quickAction")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><QrActionPage /></Layout>} />
      <Route path="/pair" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.pairClient")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><PairPage user={authStatus.user} demoMode={demoMode} /></Layout>} />
      <Route path="/pair/:code" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.pairClient")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable}><PairPage user={authStatus.user} demoMode={demoMode} /></Layout>} />
      <Route path="/settings" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.settings")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable} splitPane><SettingsPage user={authStatus.user} demoMode={demoMode} authMode={authMode} haAppSlug={authStatus.ha_app_slug} mcpOauthEnabled={Boolean(authStatus.mcp_oauth_enabled)} /></Layout>} />
      <Route path="/help" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.userGuide")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable} splitPane><Suspense fallback={<div className="p-6 text-sm text-slate-600 dark:text-slate-400">{t("common.loadingUserGuide")}</div>}><LazyHelpPage /></Suspense></Layout>} />
      <Route path="/help/*" element={<Layout user={authStatus.user} onLogout={handleLogout} title={t("nav.titles.userGuide")} demoMode={demoMode} demoResetAt={demoResetAt} authMode={authMode} updateAvailable={updateAvailable} splitPane><Suspense fallback={<div className="p-6 text-sm text-slate-600 dark:text-slate-400">{t("common.loadingUserGuide")}</div>}><LazyHelpPage /></Suspense></Layout>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
};

export const App: React.FC = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <LanguageProvider>
        <BrowserRouter basename={appBasePath === "/" ? undefined : appBasePath}>
          <HelpProvider>
            <AppRoutes />
          </HelpProvider>
        </BrowserRouter>
      </LanguageProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
