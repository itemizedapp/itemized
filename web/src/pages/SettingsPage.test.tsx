import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SettingsPage } from "./SettingsPage";
import { PrinterRecord, User } from "../api";
import { ThemeProvider } from "../components/ThemeContext";
import { LanguageProvider, LANGUAGE_STORAGE_KEY } from "../components/LanguageContext";
import { SCANNER_CAMERA_DEFAULT_STORAGE_KEY } from "../utils/scannerPreferences";

const MEMBER_USER: User = {
  id: 2,
  email: "member@home.local",
  role: "member",
  created_at: "2026-11-23T00:00:00Z",
  updated_at: "2026-11-23T00:00:00Z",
};

const ADMIN_USER: User = {
  id: 1,
  email: "admin@home.local",
  role: "admin",
  created_at: "2026-11-23T00:00:00Z",
  updated_at: "2026-11-23T00:00:00Z",
};

const LocationProbe = () => {
  const location = useLocation();
  return <div data-testid="location-probe">{`${location.pathname}${location.search}`}</div>;
};

function renderSettings(
  user: User,
  options: {
    demoMode?: boolean;
    initialEntry?: string;
    withTheme?: boolean;
    authMode?: "local" | "home_assistant";
    haAppSlug?: string;
  } = {}
) {
  const { demoMode = false, initialEntry = "/settings", withTheme = false, authMode = "local", haAppSlug } = options;
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const content = (
    <MemoryRouter initialEntries={[initialEntry]}>
      <LocationProbe />
      <SettingsPage user={user} demoMode={demoMode} authMode={authMode} haAppSlug={haAppSlug} />
    </MemoryRouter>
  );
  const result = render(
    <QueryClientProvider client={qc}>
      {withTheme ? <ThemeProvider>{content}</ThemeProvider> : content}
    </QueryClientProvider>
  );
  return { ...result, qc };
}

function getDesktopNav() {
  return screen.getByRole("navigation", { name: "Settings navigation" });
}

describe("SettingsPage role-based visibility and navigation", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  it("shows only Personal panels, falls back from admin tab URLs, and skips admin API calls for member users", () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ tokens: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(MEMBER_USER, { initialEntry: "/settings?tab=printing" });

    const nav = getDesktopNav();
    expect(nav).toHaveClass("hidden", "lg:block");
    expect(within(nav).getByText("Personal")).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "Account & Preferences" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("button", { name: "Notifications" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "API Tokens" })).toBeInTheDocument();
    expect(within(nav).queryByText("Admin")).not.toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: "General" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: "Users & SSO" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: "AI & Classification" })).not.toBeInTheDocument();
    expect(within(nav).queryByRole("button", { name: "Label Printing" })).not.toBeInTheDocument();

    // Falls back to Account & Preferences
    expect(screen.getByRole("heading", { name: "Account" })).toBeInTheDocument();
    expect(screen.getByDisplayValue("member@home.local")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Label Printers" })).not.toBeInTheDocument();

    // Mobile custom grouped dropdown shows only Personal group for members
    const mobileTrigger = screen.getByRole("button", { name: /^Settings section:/ });
    expect(mobileTrigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(mobileTrigger);
    expect(mobileTrigger).toHaveAttribute("aria-expanded", "true");
    const mobileMenu = screen.getByRole("menu", { name: "Settings section" });
    expect(within(mobileMenu).getByText("Personal")).toBeInTheDocument();
    expect(within(mobileMenu).queryByText("Admin")).not.toBeInTheDocument();
    expect(within(mobileMenu).getByRole("menuitemradio", { name: "Account & Preferences" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu", { name: "Settings section" })).not.toBeInTheDocument();

    const calledUrls = fetchMock.mock.calls.map(([u]) => String(u));
    expect(calledUrls).not.toContain("/api/settings");
    expect(calledUrls).not.toContain("/api/users");
    expect(calledUrls).not.toContain("/api/printers");
    expect(calledUrls).not.toContain("/api/label-templates");
  });

  it("switches Settings panels, syncs URL query param, and shows all Admin panels for admin users", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://itemized.example.com",
            due_date_average_count: 3,
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/users") {
        return new Response(JSON.stringify({ users: [ADMIN_USER] }), { status: 200 });
      }
      if (url === "/api/printers") {
        return new Response(JSON.stringify({ printers: [] }), { status: 200 });
      }
      if (url === "/api/label-templates") {
        return new Response(
          JSON.stringify({
            templates: [{ entity_type: "item", content: "^XA^XZ", is_custom: false, default_content: "^XA^XZ" }],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER);

    const nav = getDesktopNav();
    expect(nav).toHaveClass("hidden", "lg:block");
    expect(within(nav).getByText("Personal")).toBeInTheDocument();
    expect(within(nav).getByText("Admin")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Account" })).toBeInTheDocument();

    // Switch to Label Printing
    fireEvent.click(within(nav).getByRole("button", { name: "Label Printing" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings?tab=printing");
    expect(within(nav).getByRole("button", { name: "Label Printing" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("heading", { name: "Label Printers" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Label Designer" })).toBeInTheDocument();

    // Switch to General
    fireEvent.click(within(nav).getByRole("button", { name: "General" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings?tab=general");
    expect(screen.getByRole("heading", { name: "Instance Configuration" })).toBeInTheDocument();

    // Switch to Users & SSO
    fireEvent.click(within(nav).getByRole("button", { name: "Users & SSO" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings?tab=users-sso");
    expect(screen.getByRole("heading", { name: "Household Users" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "OIDC Single Sign-On (Optional)" })).toBeInTheDocument();

    // Switch to AI & Classification
    fireEvent.click(within(nav).getByRole("button", { name: "AI & Classification" }));
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings?tab=ai");
    expect(screen.getByRole("heading", { name: "LLM Classification & Receipt Matching (Optional)" })).toBeInTheDocument();

    // Mobile custom grouped dropdown preserves Personal and Admin groups and switches panels
    const mobileTrigger = screen.getByRole("button", { name: /^Settings section:/ });
    fireEvent.click(mobileTrigger);
    const mobileMenu = screen.getByRole("menu", { name: "Settings section" });
    expect(within(mobileMenu).getByText("Personal")).toBeInTheDocument();
    expect(within(mobileMenu).getByText("Admin")).toBeInTheDocument();
    expect(within(mobileMenu).getByRole("menuitemradio", { name: "AI & Classification" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    fireEvent.click(within(mobileMenu).getByRole("menuitemradio", { name: "Notifications" }));
    expect(screen.queryByRole("menu", { name: "Settings section" })).not.toBeInTheDocument();
    expect(screen.getByTestId("location-probe")).toHaveTextContent("/settings?tab=notifications");
    expect(screen.getByRole("heading", { name: "Push Notifications" })).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/settings", expect.any(Object));
      expect(fetchMock).toHaveBeenCalledWith("/api/users", expect.any(Object));
      expect(fetchMock).toHaveBeenCalledWith("/api/printers", expect.any(Object));
      expect(fetchMock).toHaveBeenCalledWith("/api/label-templates", expect.any(Object));
    });
  });

  it("allows admins to promote/demote users and save OIDC, General, and AI settings independently", async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            base_url: "https://itemized.example.com",
            due_date_average_count: 3,
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        return new Response(JSON.stringify({ ...body }), { status: 200 });
      }
      if (url === "/api/users") {
        return new Response(JSON.stringify({ users: [ADMIN_USER, MEMBER_USER] }), { status: 200 });
      }
      if (url === "/api/users/2" && init?.method === "PATCH") {
        return new Response(JSON.stringify({ user: { ...MEMBER_USER, role: "admin" } }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=users-sso" });

    // Other user has role selector; current admin does not
    const roleSelect = await screen.findByLabelText("Role for member@home.local");
    expect(screen.queryByLabelText("Role for admin@home.local")).not.toBeInTheDocument();

    fireEvent.change(roleSelect, { target: { value: "admin" } });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/users/2",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ role: "admin" }),
        })
      );
    });

    // All OIDC checkboxes disabled until issuer and client ID are populated
    const autoProvCheckbox = screen.getByLabelText(/Auto-provision new household members on OIDC login/i) as HTMLInputElement;
    const forceCheckbox = screen.getByLabelText(/Force OIDC login/i) as HTMLInputElement;
    const roleMappingCheckbox = screen.getByLabelText(/Assign Admin role from OIDC group/i) as HTMLInputElement;
    expect(autoProvCheckbox).toBeDisabled();
    expect(forceCheckbox).toBeDisabled();
    expect(roleMappingCheckbox).toBeDisabled();
    expect(screen.getByPlaceholderText("openid profile email")).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText("Issuer URL"), {
      target: { value: "https://idp.example.com" },
    });
    fireEvent.change(screen.getByPlaceholderText("Client ID"), {
      target: { value: "itemized" },
    });
    expect(autoProvCheckbox).not.toBeDisabled();
    expect(forceCheckbox).not.toBeDisabled();
    expect(roleMappingCheckbox).not.toBeDisabled();

    fireEvent.click(forceCheckbox);
    fireEvent.click(screen.getByRole("button", { name: "Save OIDC Settings" }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(1);
    });
    expect(patchPayloads[0]).toEqual({
      oidc_issuer: "https://idp.example.com",
      oidc_client_id: "itemized",
      oidc_scopes: "",
      oidc_groups_claim: "",
      oidc_admin_group: "",
      oidc_auto_provision: "false",
      oidc_force: "true",
    });

    // Save General independently
    const nav = getDesktopNav();
    fireEvent.click(within(nav).getByRole("button", { name: "General" }));
    const baseUrlInput = await screen.findByLabelText(/Base URL/i);
    fireEvent.change(baseUrlInput, { target: { value: "https://pantry.example.com" } });
    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "EUR" } });
    fireEvent.change(screen.getByLabelText("Location Audit Interval (days)"), { target: { value: "30" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(2);
    });
    expect(patchPayloads[1]).toEqual({
      base_url: "https://pantry.example.com",
      due_date_average_count: 3,
      audit_interval_days: 30,
      currency_code: "EUR",
    });

    // Save AI & Classification independently
    fireEvent.click(within(nav).getByRole("button", { name: "AI & Classification" }));
    fireEvent.change(screen.getByLabelText("LLM Provider"), { target: { value: "openai" } });
    fireEvent.change(screen.getByLabelText("Product Classification Model"), { target: { value: "gpt-4o-mini" } });
    fireEvent.change(screen.getByLabelText("Receipt Matching Model"), { target: { value: "gpt-4o" } });
    fireEvent.click(screen.getByRole("button", { name: "Save AI Settings" }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(3);
    });
    expect(patchPayloads[2]).toEqual({
      llm_provider: "openai",
      llm_model: "gpt-4o-mini",
      llm_receipt_model: "gpt-4o",
      llm_base_url: "",
    });
  });

  it("renders an env-managed Base URL read-only and omits it when saving other fields", async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        return new Response(JSON.stringify(body), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://pantry.example.com",
            base_url_source: "env",
            base_url_configured: "https://old.example.com",
            due_date_average_count: 3,
            currency_code: "USD",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });

    const baseUrlInput = (await screen.findByLabelText(/Base URL/i)) as HTMLInputElement;
    await waitFor(() => expect(baseUrlInput).toHaveValue("https://pantry.example.com"));
    expect(baseUrlInput).toHaveAttribute("readonly");
    expect(screen.getByText("Managed by BASE_URL environment variable")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "EUR" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));

    await waitFor(() => expect(patchPayloads).toHaveLength(1));
    expect(patchPayloads[0]).toEqual({
      due_date_average_count: 3,
      audit_interval_days: 90,
      currency_code: "EUR",
    });
  });

  it("renders an operator-managed Base URL read-only and saves the household timezone", async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        return new Response(JSON.stringify(body), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://managed.example.com",
            base_url_source: "managed",
            base_url_configured: "",
            timezone: "UTC",
            timezone_configured: "",
            due_date_average_count: 3,
            currency_code: "USD",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_managed: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });

    const baseUrlInput = (await screen.findByLabelText(/Base URL/i)) as HTMLInputElement;
    await waitFor(() => expect(baseUrlInput).toHaveValue("https://managed.example.com"));
    expect(baseUrlInput).toHaveAttribute("readonly");
    expect(screen.getByText("Managed by operator")).toBeInTheDocument();

    const grid = baseUrlInput.closest("label")?.parentElement;
    expect(grid).toHaveClass("sm:grid-cols-2");
    expect(baseUrlInput.closest("label")).toHaveClass("justify-between");
    expect(baseUrlInput).toHaveClass("h-10");

    const timezoneSelect = screen.getByLabelText("Household Timezone") as HTMLSelectElement;
    expect(timezoneSelect.tagName).toBe("SELECT");
    expect(timezoneSelect).toHaveClass("h-10");
    expect(timezoneSelect).toHaveValue("");
    expect(within(timezoneSelect).getByRole("option", { name: "Server default (UTC)" })).toBeInTheDocument();

    fireEvent.change(timezoneSelect, { target: { value: "UTC" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));

    await waitFor(() => expect(patchPayloads).toHaveLength(1));
    expect(patchPayloads[0]).toEqual({
      due_date_average_count: 3,
      audit_interval_days: 90,
      currency_code: "USD",
      timezone: "UTC",
    });
  });

  it("omits base_url when saving unrelated settings without editing it", async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        return new Response(JSON.stringify(body), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "http://localhost:8080",
            base_url_source: "request",
            base_url_configured: "",
            due_date_average_count: 3,
            currency_code: "USD",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });

    const baseUrlInput = (await screen.findByLabelText(/Base URL/i)) as HTMLInputElement;
    await waitFor(() => expect(baseUrlInput).toHaveAttribute("placeholder", "http://localhost:8080"));
    expect(baseUrlInput).toHaveValue("");

    fireEvent.change(screen.getByLabelText("Currency"), { target: { value: "EUR" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));

    await waitFor(() => expect(patchPayloads).toHaveLength(1));
    expect(patchPayloads[0]).toEqual({
      due_date_average_count: 3,
      audit_interval_days: 90,
      currency_code: "EUR",
    });
  });

  it("clears a persisted base_url override when the field is emptied", async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        return new Response(JSON.stringify(body), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://old.example.com",
            base_url_source: "db",
            base_url_configured: "https://old.example.com",
            due_date_average_count: 3,
            currency_code: "USD",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });

    const baseUrlInput = (await screen.findByLabelText(/Base URL/i)) as HTMLInputElement;
    await waitFor(() => expect(baseUrlInput).toHaveValue("https://old.example.com"));

    fireEvent.change(baseUrlInput, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));

    await waitFor(() => expect(patchPayloads).toHaveLength(1));
    expect(patchPayloads[0]).toEqual({
      base_url: "",
      due_date_average_count: 3,
      audit_interval_days: 90,
      currency_code: "USD",
    });
  });

  it("adapts Account and Users views for Home Assistant mode", async () => {
    const haAdmin: User = {
      ...ADMIN_USER,
      email: "ha-user@home-assistant.local",
      display_name: "Alice Example",
      username: "alice",
    };
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://itemized.example.com",
            base_url_source: "request",
            base_url_configured: "",
            due_date_average_count: 3,
            currency_code: "USD",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/users") {
        return new Response(
          JSON.stringify({ users: [haAdmin, { ...MEMBER_USER, email: "ha-member@home-assistant.local" }] }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(haAdmin, { initialEntry: "/settings?tab=account", authMode: "home_assistant" });

    expect(await screen.findByText(/Managed by Home Assistant/i)).toBeInTheDocument();
    expect(screen.getByText(/Alice Example/i)).toBeInTheDocument();
    expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Update Account" })).not.toBeInTheDocument();
    expect(screen.getByText("Appearance")).toBeInTheDocument();
    expect(screen.getByText("Quick Actions")).toBeInTheDocument();

    const nav = getDesktopNav();
    fireEvent.click(within(nav).getByRole("button", { name: "Users & SSO" }));

    expect(await screen.findByText(/Users and roles are managed by Home Assistant/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add User" })).not.toBeInTheDocument();
    expect(screen.queryByText(/OIDC Single Sign-On/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Role for ha-member@home-assistant.local")).not.toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Delete ha-member@home-assistant.local" })).toBeInTheDocument();
  });

  it("disables Account, OIDC, and LLM controls and shows a demo notice when demoMode is active", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://demo.itemizedapp.com",
            due_date_average_count: 3,
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/users") {
        return new Response(JSON.stringify({ users: [ADMIN_USER] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { demoMode: true });

    expect(screen.getByText(/Demo mode is active/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update Account" })).toBeDisabled();

    const nav = getDesktopNav();
    fireEvent.click(within(nav).getByRole("button", { name: "Users & SSO" }));
    expect(screen.getByPlaceholderText("Issuer URL")).toBeDisabled();
    expect(screen.getByPlaceholderText("Client ID")).toBeDisabled();
    expect(screen.getByPlaceholderText("openid profile email")).toBeDisabled();
    expect(screen.getByLabelText(/Assign Admin role from OIDC group/i)).toBeDisabled();

    fireEvent.click(within(nav).getByRole("button", { name: "AI & Classification" }));
    expect(screen.getByText("Disabled in demo mode")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Model name")).toBeDisabled();
    expect(screen.getByPlaceholderText("Vision model name")).toBeDisabled();
    expect(screen.getByPlaceholderText("Managed by environment")).toBeDisabled();
    expect(screen.getByPlaceholderText("Not configured")).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save AI Settings" })).toBeDisabled();
  });

  it("configures OIDC scopes and toggles Admin group role mapping on and off", async () => {
    const patchPayloads: Array<Record<string, unknown>> = [];
    let currentSettings: Record<string, unknown> = {
      base_url: "https://itemized.example.com",
      due_date_average_count: 3,
      oidc_issuer: "https://idp.example.com",
      oidc_client_id: "itemized",
      oidc_has_secret: true,
      oidc_scopes: "openid profile email",
      oidc_groups_claim: "",
      oidc_admin_group: "",
      oidc_auto_provision: true,
      oidc_force: false,
      llm_provider: "",
      llm_model: "",
      llm_base_url: "",
      llm_has_api_key: false,
    };
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify(currentSettings), { status: 200 });
      }
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        currentSettings = {
          ...currentSettings,
          ...body,
          oidc_auto_provision: body.oidc_auto_provision === "true" || body.oidc_auto_provision === true,
          oidc_force: body.oidc_force === "true" || body.oidc_force === true,
        };
        return new Response(JSON.stringify(currentSettings), { status: 200 });
      }
      if (url === "/api/users") {
        return new Response(JSON.stringify({ users: [ADMIN_USER] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=users-sso" });

    await screen.findByDisplayValue("https://idp.example.com");
    const scopesInput = screen.getByPlaceholderText("openid profile email");
    const roleToggle = screen.getByLabelText(/Assign Admin role from OIDC group/i) as HTMLInputElement;
    expect(roleToggle).not.toBeDisabled();
    expect(roleToggle.checked).toBe(false);
    expect(screen.queryByPlaceholderText("groups")).not.toBeInTheDocument();

    fireEvent.change(scopesInput, { target: { value: "openid profile email entitlements" } });
    fireEvent.click(roleToggle);

    const claimInput = screen.getByPlaceholderText("groups");
    const groupInput = screen.getByPlaceholderText("itemized-admins");
    fireEvent.change(claimInput, { target: { value: "entitlements" } });
    fireEvent.change(groupInput, { target: { value: "itemized-admins" } });
    fireEvent.click(screen.getByRole("button", { name: "Save OIDC Settings" }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(1);
    });
    expect(patchPayloads[0]).toEqual({
      oidc_issuer: "https://idp.example.com",
      oidc_client_id: "itemized",
      oidc_scopes: "openid profile email entitlements",
      oidc_groups_claim: "entitlements",
      oidc_admin_group: "itemized-admins",
      oidc_auto_provision: "true",
      oidc_force: "false",
    });

    // Unchecking clears oidc_admin_group on save.
    await screen.findByText("OIDC settings saved.");
    fireEvent.click(roleToggle);
    await waitFor(() => {
      expect(screen.queryByPlaceholderText("itemized-admins")).not.toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: "Save OIDC Settings" }));

    await waitFor(() => {
      expect(patchPayloads).toHaveLength(2);
    });
    expect(patchPayloads[1]).toEqual(
      expect.objectContaining({
        oidc_admin_group: "",
        oidc_groups_claim: "entitlements",
        oidc_scopes: "openid profile email entitlements",
      })
    );
  });

  it("keeps env-configured LLM fields read-only and never shows the API key in demo mode", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://demo.itemizedapp.com",
            due_date_average_count: 3,
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "openai",
            llm_model: "gpt-4o-mini",
            llm_receipt_model: "gpt-4o",
            llm_base_url: "",
            llm_has_api_key: true,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/users") {
        return new Response(JSON.stringify({ users: [ADMIN_USER] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { demoMode: true, initialEntry: "/settings?tab=ai" });

    expect(await screen.findByText("Configured via environment (read-only in demo mode)")).toBeInTheDocument();
    expect(screen.getByLabelText("LLM Provider")).toBeDisabled();
    expect(screen.getByLabelText("LLM Provider")).toHaveValue("openai");
    expect(screen.getByLabelText("Product Classification Model")).toBeDisabled();
    expect(screen.getByLabelText("Product Classification Model")).toHaveValue("gpt-4o-mini");
    expect(screen.getByLabelText("Receipt Matching Model")).toBeDisabled();
    expect(screen.getByLabelText("Receipt Matching Model")).toHaveValue("gpt-4o");

    const baseUrl = screen.getByPlaceholderText("Managed by environment");
    expect(baseUrl).toBeDisabled();
    expect(baseUrl).toHaveValue("");

    const apiKey = screen.getByPlaceholderText("Configured via environment");
    expect(apiKey).toBeDisabled();
    expect(apiKey).toHaveValue("");
    expect(screen.queryByText("demo-secret-key")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Test Connection" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save AI Settings" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Google Gemini/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/settings", expect.objectContaining({ method: "PATCH" }));
  });

  it("renders operator-managed LLM settings as read-only", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://managed.example.com",
            due_date_average_count: 3,
            timezone: "UTC",
            timezone_configured: "",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_managed: true,
            llm_provider: "",
            llm_model: "",
            llm_receipt_model: "",
            llm_base_url: "",
            llm_has_api_key: true,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/users") {
        return new Response(JSON.stringify({ users: [ADMIN_USER] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=ai" });

    expect(await screen.findByText("Managed by operator")).toBeInTheDocument();
    expect(screen.getByLabelText("LLM Provider")).toBeDisabled();
    expect(screen.getByLabelText("Product Classification Model")).toBeDisabled();
    expect(screen.getByLabelText("Receipt Matching Model")).toBeDisabled();
    const managedInputs = screen.getAllByPlaceholderText("Managed by operator");
    expect(managedInputs.length).toBeGreaterThan(0);
    managedInputs.forEach((input) => expect(input).toBeDisabled());
    expect(screen.getByRole("button", { name: "Test Connection" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Save AI Settings" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /Google Gemini/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/settings", expect.objectContaining({ method: "PATCH" }));
  });

  it("filters printer drivers to browser_pdf when network printers are disabled", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === "/api/printers") {
        return new Response(JSON.stringify({ printers: [], network_printers_enabled: false }), { status: 200 });
      }
      if (url === "/api/label-templates") {
        return new Response(JSON.stringify({ templates: [] }), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(JSON.stringify({ base_url: "https://managed.example.com" }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });

    const driverSelect = (await screen.findByLabelText("Printer driver")) as HTMLSelectElement;
    await waitFor(() => expect(driverSelect).toHaveValue("browser_pdf"));
    expect(Array.from(driverSelect.options).map((opt) => opt.value)).toEqual(["browser_pdf"]);
  });

  it("invalidates auth-status when adding or deleting a printer", async () => {
    let printers: PrinterRecord[] = [
      {
        id: 1,
        name: "Kitchen Zebra",
        description: null,
        driver: "raw_tcp_zpl",
        endpoint: "192.168.1.50:9100",
        printer_model: null,
        enabled: true,
      },
    ];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings") {
        return new Response(
          JSON.stringify({
            base_url: "https://itemized.example.com",
            due_date_average_count: 3,
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/printers" && (!init?.method || init.method === "GET")) {
        return new Response(JSON.stringify({ printers }), { status: 200 });
      }
      if (url === "/api/printers" && init?.method === "POST") {
        printers = [
          ...printers,
          {
            id: 2,
            name: "Garage Zebra",
            description: null,
            driver: "ipp_zpl",
            endpoint: "http://192.168.1.51:631/ipp/print",
            printer_model: null,
            enabled: true,
          },
        ];
        return new Response(JSON.stringify({ printer: printers[printers.length - 1] }), { status: 201 });
      }
      if (url === "/api/printers/2/detect-media" && init?.method === "POST") {
        return new Response(JSON.stringify({ printer: printers[printers.length - 1] }), { status: 200 });
      }
      if (url === "/api/printers/1" && init?.method === "DELETE") {
        printers = printers.filter((p) => p.id !== 1);
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url === "/api/label-templates") {
        return new Response(JSON.stringify({ templates: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { qc } = renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    expect(await screen.findByText("Kitchen Zebra")).toBeInTheDocument();

    // Add printer -> invalidates auth-status
    fireEvent.change(screen.getByPlaceholderText("Printer name"), { target: { value: "Garage Zebra" } });
    fireEvent.change(screen.getByLabelText("Printer driver"), { target: { value: "ipp_zpl" } });
    fireEvent.change(screen.getByPlaceholderText("http://192.168.1.50:631/ipp/print"), {
      target: { value: "http://192.168.1.51:631/ipp/print" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Add Printer" }));

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["auth-status"] });
    });

    invalidateSpy.mockClear();

    // Delete printer -> invalidates auth-status
    const deleteBtn = await screen.findByRole("button", { name: "Delete Kitchen Zebra" });
    fireEvent.click(deleteBtn);

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ["auth-status"] });
    });
  });
});

describe("SettingsPage Appearance, Quick Actions, and API Tokens", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    document.documentElement.classList.remove("dark");
  });

  it("shows Appearance selector for member users and saves selection to profile via PATCH /api/auth/account", async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/account" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return new Response(JSON.stringify({ user: { ...MEMBER_USER, theme: body.theme } }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(MEMBER_USER, { withTheme: true });

    expect(screen.getByText("Appearance")).toBeInTheDocument();
    const darkRadio = screen.getByRole("radio", { name: "Dark" });
    fireEvent.click(darkRadio);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/account",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ theme: "dark" }),
        })
      );
    });
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(await screen.findByText("Theme preference saved.")).toBeInTheDocument();
  });

  it("rolls back theme and shows an error when saving fails", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: "server error" }), { status: 500 }));
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(MEMBER_USER, { withTheme: true });

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    expect(await screen.findByText("server error")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "System" })).toHaveAttribute("aria-checked", "true");
  });

  it("applies theme locally in demo mode without calling PATCH /api/auth/account", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({}), { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(MEMBER_USER, { demoMode: true, withTheme: true });

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(await screen.findByText("Theme updated locally for this browser.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/auth/account", expect.anything());
  });

  it("toggles quick actions preference via PATCH /api/auth/account and supports demo mode locally", async () => {
    const patchPayloads: unknown[] = [];
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/account" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        return new Response(
          JSON.stringify({ user: { ...MEMBER_USER, quick_actions_enabled: body.quick_actions_enabled } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderSettings(MEMBER_USER, { withTheme: true });

    const group = screen.getByRole("radiogroup", { name: "Quick actions" });
    const enabledBtn = group.querySelector('button[aria-checked="true"]') as HTMLButtonElement;
    expect(enabledBtn).toHaveTextContent("Enabled");

    fireEvent.click(screen.getByRole("radio", { name: "Disabled" }));
    expect(await screen.findByText("Quick actions preference saved.")).toBeInTheDocument();
    expect(patchPayloads).toEqual([{ quick_actions_enabled: false }]);
    expect(screen.getByRole("radio", { name: "Disabled" })).toHaveAttribute("aria-checked", "true");
    unmount();

    // Demo mode updates locally without calling PATCH /api/auth/account
    const demoFetch = vi.fn();
    vi.stubGlobal("fetch", demoFetch);
    renderSettings(MEMBER_USER, { demoMode: true, withTheme: true });

    fireEvent.click(screen.getByRole("radio", { name: "Disabled" }));
    expect(await screen.findByText("Quick actions preference updated locally for this session.")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Disabled" })).toHaveAttribute("aria-checked", "true");
    expect(demoFetch).not.toHaveBeenCalledWith("/api/auth/account", expect.anything());
  });

  it("creates, reveals once, lists, and revokes Personal API Tokens and disables controls in demo mode", async () => {
    let tokens: Array<{
      id: number;
      user_id: number;
      name: string;
      token_prefix: string;
      last_used_at: string | null;
      expires_at: string | null;
      created_at: string;
    }> = [];
    const createdPayloads: unknown[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/auth/tokens" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ tokens }), { status: 200 });
        }
        if (url === "/api/auth/tokens" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          createdPayloads.push(body);
          const meta = {
            id: 7,
            user_id: 2,
            name: body.name,
            token_prefix: "itm_abcd1234",
            last_used_at: null,
            expires_at: "2027-02-26T00:00:00Z",
            created_at: "2026-11-28T10:00:00Z",
          };
          tokens = [meta];
          return new Response(JSON.stringify({ token: "itm_abcd1234secretvalue", metadata: meta }), { status: 201 });
        }
        if (url === "/api/auth/tokens/7" && init?.method === "DELETE") {
          tokens = [];
          return new Response(JSON.stringify({ deleted: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const { unmount } = renderSettings(MEMBER_USER, { initialEntry: "/settings?tab=api-tokens", withTheme: true });

    expect(await screen.findByText("No personal API tokens yet.")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Token name"), { target: { value: "Home Assistant" } });
    fireEvent.change(screen.getByLabelText("Token expiration"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: /Create Token/i }));

    const reveal = await screen.findByTestId("api-token-reveal");
    expect(reveal).toHaveTextContent("Home Assistant");
    expect(screen.getByLabelText("Created API token")).toHaveValue("itm_abcd1234secretvalue");
    expect(createdPayloads).toEqual([{ name: "Home Assistant", expires_in_days: 90 }]);
    expect(await screen.findByText("itm_abcd1234...")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Revoke Home Assistant" }));
    expect(await screen.findByText("No personal API tokens yet.")).toBeInTheDocument();
    unmount();

    // Demo mode disables API token creation
    renderSettings(MEMBER_USER, { initialEntry: "/settings?tab=api-tokens", demoMode: true, withTheme: true });
    expect(screen.getByLabelText("Token name")).toBeDisabled();
    expect(screen.getByRole("button", { name: /Create Token/i })).toBeDisabled();
  });

  it("supports new printer drivers, hides endpoint for browser_pdf, and saves structured visual templates", async () => {
    let savedTemplateContent = "";
    const createdPrinters: Record<string, unknown>[] = [];
    const defaultItemJSON = JSON.stringify({
      version: 1,
      padding_mm: 2,
      qr: { enabled: true, position: "middle_left", size: "md" },
      fields: [
        { field: "product_name", enabled: true, position: "top_right", align: "left", size: "lg", bold: true, max_lines: 3 },
        { field: "due_date", enabled: true, position: "bottom_right", align: "right", size: "md", bold: false, max_lines: 1, icon: "hourglass", date_format: "2006-01-02" },
      ],
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/printers" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ printers: [] }), { status: 200 });
        }
        if (url === "/api/printers" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          createdPrinters.push(body);
          return new Response(JSON.stringify({ printer: { id: 1, ...body } }), { status: 201 });
        }
        if (url === "/api/label-templates") {
          return new Response(
            JSON.stringify({
              templates: [{ entity_type: "item", content: defaultItemJSON, is_custom: false, default_content: defaultItemJSON }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/label-templates/preview") {
          return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "Content-Type": "image/png" } });
        }
        if (url === "/api/label-templates/item" && init?.method === "PUT") {
          const body = JSON.parse(String(init.body));
          savedTemplateContent = body.content;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });

    // Switching to an IPP driver defaults Label Size to Auto-detect... and hides manual width/height
    const driverSelect = (await screen.findByLabelText("Printer driver")) as HTMLSelectElement;
    expect(driverSelect.options[driverSelect.options.length - 1].value).toBe("browser_pdf");
    fireEvent.change(driverSelect, { target: { value: "ipp_zpl" } });
    expect((screen.getByLabelText("Label size preset") as HTMLSelectElement).value).toBe("auto");
    expect(screen.queryByLabelText("Label width")).not.toBeInTheDocument();

    fireEvent.change(driverSelect, { target: { value: "brother_ql_tcp" } });
    expect(screen.getByPlaceholderText("192.168.1.50:9100")).toBeInTheDocument();

    // Unit-aware dimension bounds allow 4 x 2 inches
    fireEvent.change(screen.getByLabelText("Dimension unit"), { target: { value: "in" } });
    const widthInput = screen.getByLabelText("Label width") as HTMLInputElement;
    expect(Number(widthInput.min)).toBeLessThan(1);
    fireEvent.change(widthInput, { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Label height"), { target: { value: "2" } });

    // Switching to browser_pdf omits endpoint input cleanly and submits empty endpoint
    fireEvent.change(driverSelect, { target: { value: "browser_pdf" } });
    expect(screen.queryByPlaceholderText("192.168.1.50:9100")).not.toBeInTheDocument();
    expect(screen.queryByText(/Opens exact-size PDF/i)).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Printer name"), { target: { value: "Desktop PDF" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Printer" }));

    await waitFor(() => {
      expect(createdPrinters).toHaveLength(1);
    });
    expect(createdPrinters[0]).toMatchObject({
      name: "Desktop PDF",
      driver: "browser_pdf",
      endpoint: "",
    });

    // Printer driver, preview size, and add-element dropdowns are width-constrained to prevent mobile horizontal overflow
    expect(driverSelect.className).toContain("w-full");
    expect(driverSelect.className).toContain("max-w-full");
    expect(driverSelect.className).toContain("min-w-0");
    const previewSizeSelect = screen.getByLabelText("Preview label size");
    expect(previewSizeSelect.className).toContain("w-full");
    expect(previewSizeSelect.className).toContain("max-w-full");
    expect(previewSizeSelect.className).toContain("min-w-0");

    // Cell-focused 3x3 Label Grid: select Middle Left -> delete QR (from mobile card) -> select Top Center -> add QR -> select Top Right -> center-align Product Name (from desktop table)
    fireEvent.click(screen.getByRole("button", { name: "Select Middle Left cell" }));
    const elementsContainer = screen.getByTestId("label-elements-container");
    expect(elementsContainer.className).toContain("@container");
    const mobileElements = screen.getByTestId("label-elements-mobile-list");
    expect(mobileElements.className).toContain("@[680px]:hidden");
    expect(mobileElements.className).not.toContain("overflow-x-auto");
    const desktopElements = screen.getByTestId("label-elements-desktop-table");
    expect(desktopElements.className).toContain("hidden");
    expect(desktopElements.className).toContain("@[680px]:block");
    expect(desktopElements.className).not.toContain("overflow-x-auto");

    fireEvent.click(within(mobileElements).getByRole("button", { name: "Delete QR Code" }));
    fireEvent.click(screen.getByRole("button", { name: "Select Top Center cell" }));
    const addSelect = screen.getByLabelText("Element to add to Top Center");
    expect(within(addSelect).getByRole("option", { name: "Item Name" })).toBeInTheDocument();
    expect(addSelect.className).toContain("min-w-0");
    expect(addSelect.className).toContain("max-w-full");
    fireEvent.change(addSelect, { target: { value: "qr" } });
    fireEvent.click(screen.getByRole("button", { name: "Add" }));
    fireEvent.click(screen.getByRole("button", { name: "Select Top Right cell" }));
    fireEvent.click(
      within(screen.getByTestId("label-elements-desktop-table")).getByRole("button", {
        name: "Product Name alignment: center",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));

    await waitFor(() => {
      expect(savedTemplateContent).not.toBe("");
    });
    const parsed = JSON.parse(savedTemplateContent);
    expect(parsed.qr.position).toBe("top_center");
    expect(parsed.fields[0].align).toBe("center");
    expect(Array.isArray(parsed.fields)).toBe(true);
  });

  it("shows Die-Cut/Continuous media type only for Brother QL and TSPL drivers", async () => {
    const createdPrinters: Record<string, unknown>[] = [];
    const existingPrinters = [
      {
        id: 1,
        name: "Brother QL",
        driver: "brother_ql_tcp",
        endpoint: "192.168.1.50:9100",
        enabled: true,
        label_width_mm: 62,
        label_height_mm: 40,
        dpi: 300,
        media_type: "continuous",
      },
      {
        id: 2,
        name: "Rollo TSPL",
        driver: "tspl_tcp",
        endpoint: "192.168.1.51:9100",
        enabled: true,
        label_width_mm: 50,
        label_height_mm: 25,
        dpi: 203,
        media_type: "die_cut",
      },
      {
        id: 3,
        name: "Zebra Raw",
        driver: "raw_tcp_zpl",
        endpoint: "192.168.1.52:9100",
        enabled: true,
        label_width_mm: 57.15,
        label_height_mm: 31.75,
        dpi: 203,
        media_type: "die_cut",
      },
      {
        id: 4,
        name: "CUPS PDF",
        driver: "ipp_pdf",
        endpoint: "http://192.168.1.53:631/printers/dymo",
        enabled: true,
        label_width_mm: 57.15,
        label_height_mm: 31.75,
        dpi: 300,
        media_type: "die_cut",
      },
      {
        id: 5,
        name: "Zebra ZSB",
        driver: "ipp_zpl",
        endpoint: "http://192.168.1.54:631/ipp/print",
        enabled: true,
        label_width_mm: 57.15,
        label_height_mm: 31.75,
        dpi: 300,
        media_type: "die_cut",
      },
      {
        id: 6,
        name: "Local PDF",
        driver: "browser_pdf",
        endpoint: "",
        enabled: true,
        label_width_mm: 57.15,
        label_height_mm: 31.75,
        dpi: 300,
        media_type: "die_cut",
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/printers" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ printers: existingPrinters }), { status: 200 });
        }
        if (url === "/api/printers" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          createdPrinters.push(body);
          return new Response(JSON.stringify({ printer: { id: 99, ...body } }), { status: 201 });
        }
        if (url === "/api/label-templates") {
          return new Response(JSON.stringify({ templates: [] }), { status: 200 });
        }
        if (url === "/api/label-templates/preview") {
          return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "Content-Type": "image/png" } });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });

    // Configured printer list shows media type only for brother_ql_tcp and tspl_tcp
    const findPrinterRow = (name: string) =>
      screen
        .getAllByText(name)
        .map((el) => el.closest("div.py-2\\.5"))
        .find(Boolean) as HTMLElement;
    await waitFor(() => expect(findPrinterRow("Brother QL")).toBeTruthy());
    const brotherRow = findPrinterRow("Brother QL");
    expect(within(brotherRow).getByText("Continuous")).toBeInTheDocument();

    const tsplRow = findPrinterRow("Rollo TSPL");
    expect(within(tsplRow).getByText("Die-Cut")).toBeInTheDocument();

    for (const name of ["Zebra Raw", "CUPS PDF", "Zebra ZSB", "Local PDF"]) {
      const row = findPrinterRow(name);
      expect(within(row).queryByText("Die-Cut")).not.toBeInTheDocument();
      expect(within(row).queryByText("Continuous")).not.toBeInTheDocument();
    }

    // Form shows Media type selector only for brother_ql_tcp and tspl_tcp
    const driverSelect = screen.getByLabelText("Printer driver") as HTMLSelectElement;
    expect(driverSelect.value).toBe("brother_ql_tcp");
    expect(screen.getByLabelText("Media type")).toBeInTheDocument();

    fireEvent.change(driverSelect, { target: { value: "tspl_tcp" } });
    expect(screen.getByLabelText("Media type")).toBeInTheDocument();

    for (const driver of ["raw_tcp_zpl", "ipp_zpl", "ipp_pdf", "browser_pdf"]) {
      fireEvent.change(driverSelect, { target: { value: driver } });
      expect(screen.queryByLabelText("Media type")).not.toBeInTheDocument();
    }

    // Switching from a continuous Brother preset to browser_pdf submits media_type: "die_cut"
    fireEvent.change(driverSelect, { target: { value: "brother_ql_tcp" } });
    fireEvent.change(screen.getByLabelText("Label size preset"), { target: { value: "dk2205" } });
    expect((screen.getByLabelText("Media type") as HTMLSelectElement).value).toBe("continuous");

    fireEvent.change(driverSelect, { target: { value: "browser_pdf" } });
    expect(screen.queryByLabelText("Media type")).not.toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Printer name"), { target: { value: "New Browser PDF" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Printer" }));

    await waitFor(() => {
      expect(createdPrinters).toHaveLength(1);
    });
    expect(createdPrinters[0]).toMatchObject({
      name: "New Browser PDF",
      driver: "browser_pdf",
      media_type: "die_cut",
    });
  });

  it("supports per-printer rotation across drivers, summary display, editing, and live preview", async () => {
    const createdPrinters: Record<string, unknown>[] = [];
    const updatedPrinters: { id: string; body: Record<string, unknown> }[] = [];
    const previewPayloads: Record<string, unknown>[] = [];
    const existingPrinters: PrinterRecord[] = [
      {
        id: 1,
        name: "Brother Roll",
        description: null,
        driver: "brother_ql_tcp",
        endpoint: "192.168.1.50:9100",
        printer_model: null,
        enabled: true,
        label_width_mm: 62,
        label_height_mm: 100,
        dpi: 300,
        media_type: "continuous",
        rotation: 90,
      },
      {
        id: 2,
        name: "CUPS QL600",
        description: null,
        driver: "ipp_pdf",
        endpoint: "http://192.168.1.51:631/printers/ql600",
        printer_model: null,
        enabled: true,
        label_width_mm: 62,
        label_height_mm: 40,
        dpi: 300,
        media_type: "die_cut",
        rotation: 270,
      },
      {
        id: 3,
        name: "Unrotated PDF",
        description: null,
        driver: "browser_pdf",
        endpoint: "",
        printer_model: null,
        enabled: true,
        label_width_mm: 57.15,
        label_height_mm: 31.75,
        dpi: 300,
        media_type: "die_cut",
        rotation: 0,
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/printers" && (!init?.method || init.method === "GET")) {
          return new Response(JSON.stringify({ printers: existingPrinters }), { status: 200 });
        }
        if (url === "/api/printers" && init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          createdPrinters.push(body);
          return new Response(JSON.stringify({ printer: { id: 99, ...body } }), { status: 201 });
        }
        const patchMatch = url.match(/^\/api\/printers\/(\d+)$/);
        if (patchMatch && init?.method === "PATCH") {
          const body = JSON.parse(String(init.body));
          updatedPrinters.push({ id: patchMatch[1], body });
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/label-templates") {
          return new Response(JSON.stringify({ templates: [] }), { status: 200 });
        }
        if (url === "/api/label-templates/preview") {
          previewPayloads.push(JSON.parse(String(init?.body)));
          return new Response(new Uint8Array([137, 80, 78, 71]), { status: 200, headers: { "Content-Type": "image/png" } });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });

    // Summary shows non-zero rotation and omits 0°.
    const findPrinterRow = (name: string) =>
      screen
        .getAllByText(name)
        .map((el) => el.closest("div.py-2\\.5"))
        .find(Boolean) as HTMLElement;
    await waitFor(() => expect(findPrinterRow("Brother Roll")).toBeTruthy());
    const brotherRow = findPrinterRow("Brother Roll");
    expect(within(brotherRow).getByText("90°")).toBeInTheDocument();
    const cupsRow = findPrinterRow("CUPS QL600");
    expect(within(cupsRow).getByText("270°")).toBeInTheDocument();
    const unrotatedRow = findPrinterRow("Unrotated PDF");
    expect(within(unrotatedRow).queryByText("0°")).not.toBeInTheDocument();

    // Rotation selector is rendered across drivers and label sizes (including IPP auto-detect).
    const driverSelect = screen.getByLabelText("Printer driver") as HTMLSelectElement;
    const rotationSelect = screen.getByLabelText("Label rotation") as HTMLSelectElement;
    expect(Array.from(rotationSelect.options).map((o) => o.textContent)).toEqual(["0°", "90°", "180°", "270°"]);
    for (const drv of ["brother_ql_tcp", "ipp_pdf", "raw_tcp_zpl", "browser_pdf"]) {
      fireEvent.change(driverSelect, { target: { value: drv } });
      expect(screen.getByLabelText("Label rotation")).toBeInTheDocument();
    }

    // Creating a printer submits the selected rotation.
    fireEvent.change(screen.getByPlaceholderText("Printer name"), { target: { value: "Rotated Local" } });
    fireEvent.change(screen.getByLabelText("Label rotation"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Add Printer" }));
    await waitFor(() => expect(createdPrinters).toHaveLength(1));
    expect(createdPrinters[0]).toMatchObject({ name: "Rotated Local", driver: "browser_pdf", rotation: 90 });

    // Editing a rotated printer reloads its rotation and submits updates.
    fireEvent.click(screen.getByLabelText("Edit CUPS QL600"));
    expect((screen.getByLabelText("Label rotation") as HTMLSelectElement).value).toBe("270");
    fireEvent.change(screen.getByLabelText("Label rotation"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Printer" }));
    await waitFor(() => expect(updatedPrinters).toHaveLength(1));
    expect(updatedPrinters[0]).toEqual({ id: "2", body: expect.objectContaining({ rotation: 180 }) });

    // Live Preview inherits configured printer rotation and shows it in option/header.
    const previewSelect = screen.getByLabelText("Preview label size") as HTMLSelectElement;
    const brotherOption = Array.from(previewSelect.options).find((o) => o.value === "printer:1");
    expect(brotherOption?.textContent).toContain("90°");
    const unrotatedOption = Array.from(previewSelect.options).find((o) => o.value === "printer:3");
    expect(unrotatedOption?.textContent).not.toContain("0°");

    fireEvent.change(previewSelect, { target: { value: "printer:1" } });
    expect(await screen.findByText(/Live Preview \(62\.0 × 100\.0 mm @ 300 DPI · 90°\)/)).toBeInTheDocument();
    await waitFor(() => {
      expect(previewPayloads.some((p) => p.rotation === 90 && p.width_mm === 62 && p.height_mm === 100)).toBe(true);
    });

    fireEvent.change(previewSelect, { target: { value: "preset:2.25x1.25" } });
    expect(await screen.findByText("Live Preview (57.2 × 31.8 mm @ 300 DPI)")).toBeInTheDocument();
    await waitFor(() => {
      expect(previewPayloads[previewPayloads.length - 1]).toMatchObject({ rotation: 0 });
    });
  });

  it("shows HA internal URL helper and notifications notice in home_assistant mode, and omits them in local mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/auth/tokens") return new Response(JSON.stringify({ tokens: [] }), { status: 200 });
        if (url === "/api/notifications/config") {
          return new Response(JSON.stringify({ configured: true, vapid_public_key: "k" }), { status: 200 });
        }
        if (url === "/api/notifications/preferences") {
          return new Response(
            JSON.stringify({ due_soon_enabled: true, due_soon_days: 3, notify_hour: 8, timezone: "UTC" }),
            { status: 200 }
          );
        }
        if (url === "/api/notifications/targets") return new Response(JSON.stringify({ targets: [] }), { status: 200 });
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const { unmount } = renderSettings(MEMBER_USER, {
      initialEntry: "/settings?tab=api-tokens",
      authMode: "home_assistant",
      haAppSlug: "727c692a_itemized",
    });

    const helper = await screen.findByTestId("ha-integration-helper");
    expect(helper).toBeInTheDocument();
    expect(within(helper).getByDisplayValue("http://727c692a-itemized:8080")).toBeInTheDocument();
    expect(within(helper).getByRole("link", { name: /Install itemized-hass in HACS/i })).toHaveAttribute(
      "href",
      "https://my.home-assistant.io/redirect/hacs_repository/?owner=itemizedapp&repository=itemized-hass&category=integration"
    );

    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(await screen.findByTestId("ha-notifications-notice")).toBeInTheDocument();
    unmount();

    // Local mode omits both helpers.
    renderSettings(MEMBER_USER, {
      initialEntry: "/settings?tab=api-tokens",
      authMode: "local",
      haAppSlug: "727c692a_itemized",
    });
    expect(screen.queryByTestId("ha-integration-helper")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
    expect(screen.queryByTestId("ha-notifications-notice")).not.toBeInTheDocument();
  });

  it("populates AI quick-setup presets without auto-saving and tests draft connections", async () => {
    const testPayloads: Array<Record<string, unknown>> = [];
    const patchPayloads: Array<Record<string, unknown>> = [];
    let testCall = 0;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            base_url: "https://itemized.example.com",
            due_date_average_count: 3,
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_receipt_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/settings" && init?.method === "PATCH") {
        patchPayloads.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({}), { status: 200 });
      }
      if (url === "/api/settings/llm/test" && init?.method === "POST") {
        testCall++;
        testPayloads.push(JSON.parse(String(init.body)));
        if (testCall === 1) {
          return new Response(
            JSON.stringify({
              ok: true,
              classification: { tested: true, ok: true },
              receipt: { tested: true, ok: true },
            }),
            { status: 200 }
          );
        }
        return new Response(
          JSON.stringify({
            ok: false,
            classification: { tested: true, ok: true },
            receipt: { tested: true, ok: false, error: "Request rejected by provider (check model name or vision support)" },
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=ai" });

    // Test Connection disabled until provider + model are entered
    const testBtn = await screen.findByRole("button", { name: "Test Connection" });
    expect(testBtn).toBeDisabled();

    // Google Gemini preset populates models, AI Studio link, and privacy note without saving
    fireEvent.click(screen.getByRole("button", { name: /Google Gemini/i }));
    expect(screen.getByLabelText("LLM Provider")).toHaveValue("gemini");
    expect(screen.getByLabelText("Product Classification Model")).toHaveValue("gemini-flash-lite-latest");
    expect(screen.getByLabelText("Receipt Matching Model")).toHaveValue("gemini-flash-lite-latest");
    expect(screen.getByLabelText(/Base URL/i)).toHaveValue("");
    const guidance = screen.getByTestId("ai-preset-guidance");
    expect(within(guidance).getByRole("link", { name: /Google AI Studio/i })).toHaveAttribute(
      "href",
      "https://aistudio.google.com/apikey"
    );
    expect(guidance).toHaveTextContent(/improve its models/i);
    expect(patchPayloads).toHaveLength(0);
    expect(testBtn).toBeEnabled();

    // Test Connection posts draft values (omitting blank api key) and displays pass state
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "gem-key" } });
    fireEvent.click(testBtn);
    await waitFor(() => expect(testPayloads).toHaveLength(1));
    expect(testPayloads[0]).toEqual({
      llm_provider: "gemini",
      llm_model: "gemini-flash-lite-latest",
      llm_receipt_model: "gemini-flash-lite-latest",
      llm_base_url: "",
      llm_api_key: "gem-key",
    });
    const res1 = await screen.findByTestId("llm-test-result");
    expect(res1).toHaveTextContent("Product classification: Connected");
    expect(res1).toHaveTextContent("Receipt vision: Connected");
    expect(patchPayloads).toHaveLength(0);

    // Groq preset populates OpenAI-compatible URL, editable text model, blank receipt model, and Groq link
    fireEvent.click(screen.getByRole("button", { name: /^Groq/i }));
    expect(screen.queryByTestId("llm-test-result")).not.toBeInTheDocument();
    expect(screen.getByLabelText("LLM Provider")).toHaveValue("openai-compatible");
    expect(screen.getByLabelText(/Base URL/i)).toHaveValue("https://api.groq.com/openai/v1");
    expect(screen.getByLabelText("Product Classification Model")).toHaveValue("openai/gpt-oss-20b");
    expect(screen.getByLabelText("Receipt Matching Model")).toHaveValue("");
    expect(within(screen.getByTestId("ai-preset-guidance")).getByRole("link", { name: /Groq Console/i })).toHaveAttribute(
      "href",
      "https://console.groq.com/keys"
    );

    // Ollama preset populates local URL and clears key requirement
    fireEvent.click(screen.getByRole("button", { name: /^Ollama/i }));
    expect(screen.getByLabelText("LLM Provider")).toHaveValue("openai-compatible");
    expect(screen.getByLabelText(/Base URL/i)).toHaveValue("http://ollama:11434/v1");
    expect(screen.getByTestId("ai-preset-guidance")).toHaveTextContent(/no API key required/i);

    // Mixed test failure displays per-feature error
    fireEvent.change(screen.getByLabelText("Product Classification Model"), { target: { value: "llama3.2" } });
    fireEvent.change(screen.getByLabelText("Receipt Matching Model"), { target: { value: "text-only" } });
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Test Connection" }));
    await waitFor(() => expect(testPayloads).toHaveLength(2));
    expect(testPayloads[1]).toEqual({
      llm_provider: "openai-compatible",
      llm_model: "llama3.2",
      llm_receipt_model: "text-only",
      llm_base_url: "http://ollama:11434/v1",
    });
    const res2 = await screen.findByTestId("llm-test-result");
    expect(res2).toHaveTextContent("Product classification: Connected");
    expect(res2).toHaveTextContent("Receipt vision: Request rejected by provider");
  });

  it("renders Updates & Version card in General settings with toggle, manual check, and lock states", async () => {
    window.localStorage.setItem("itemized_dismissed_update_version", "1.18.0");
    const patchPayloads: Array<Record<string, unknown>> = [];
    let checkCalls = 0;
    let source: "default" | "db" | "env" | "managed" = "default";
    let enabled = true;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && (!init?.method || init.method === "GET")) {
        return new Response(
          JSON.stringify({
            base_url: "https://itemized.example.com",
            base_url_source: "request",
            base_url_configured: "",
            timezone: "UTC",
            timezone_configured: "",
            due_date_average_count: 3,
            currency_code: "USD",
            app_version: "1.17.0",
            update_check_enabled: enabled,
            update_check_source: source,
            update_latest_version: "1.18.0",
            update_release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
            update_checked_at: "2026-12-19T12:00:00Z",
            oidc_issuer: "",
            oidc_client_id: "",
            oidc_has_secret: false,
            oidc_auto_provision: false,
            oidc_force: false,
            llm_provider: "",
            llm_model: "",
            llm_receipt_model: "",
            llm_base_url: "",
            llm_has_api_key: false,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        patchPayloads.push(body);
        if (typeof body.update_check_enabled === "boolean") {
          enabled = body.update_check_enabled;
          source = "db";
        }
        return new Response(JSON.stringify({ update_check_enabled: enabled, update_check_source: source }), { status: 200 });
      }
      if (url === "/api/settings/update-check" && init?.method === "POST") {
        checkCalls++;
        return new Response(
          JSON.stringify({
            app_version: "1.17.0",
            update_check_enabled: true,
            update_check_source: source,
            update_latest_version: "1.18.0",
            update_release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
            update_checked_at: "2026-12-19T13:00:00Z",
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });

    // Even when sidebar badge is dismissed, Settings still shows available update.
    expect(await screen.findByText("Update available: v1.18.0")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Release notes/i })).toHaveAttribute(
      "href",
      "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0"
    );
    expect(screen.getByRole("link", { name: /Privacy details/i })).toHaveAttribute(
      "href",
      "https://github.com/itemizedapp/itemized/blob/main/PRIVACY.md"
    );

    // Manual Check now calls POST /api/settings/update-check.
    const checkBtn = screen.getByRole("button", { name: "Check now" });
    expect(checkBtn).not.toBeDisabled();
    fireEvent.click(checkBtn);
    await waitFor(() => expect(checkCalls).toBe(1));

    // Toggle sends PATCH /api/settings.
    const toggle = screen.getByLabelText(/Check for updates automatically/i);
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => expect(patchPayloads).toContainEqual({ update_check_enabled: false }));
    unmount();

    // Env-locked state disables toggle and Check now and displays explanation.
    source = "env";
    enabled = false;
    const { unmount: unmountEnv } = renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });
    expect(await screen.findByText("Managed by DISABLE_UPDATE_CHECK environment variable")).toBeInTheDocument();
    expect(screen.getByLabelText(/Check for updates automatically/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Check now" })).toBeDisabled();
    unmountEnv();

    // Operator-managed state displays explanation.
    source = "managed";
    enabled = false;
    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });
    expect(await screen.findByText("Managed by operator")).toBeInTheDocument();
    expect(screen.getByLabelText(/Check for updates automatically/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Check now" })).toBeDisabled();
    window.localStorage.removeItem("itemized_dismissed_update_version");
  });

  it("supports drag-and-drop reordering in Label Designer mobile cards and desktop table without affecting other cells or QR", async () => {
    const initialSpec = {
      padding_mm: 2,
      qr: { enabled: true, position: "middle_right", size: "sm" },
      fields: [
        { field: "product_name", enabled: true, position: "middle_right", align: "left", size: "md", bold: true, max_lines: 2 },
        { field: "location_name", enabled: true, position: "top_left", align: "left", size: "sm", bold: false, max_lines: 1 },
        { field: "item_name", enabled: true, position: "middle_right", align: "left", size: "sm", bold: false, max_lines: 2 },
        { field: "freezer_badge", enabled: false, position: "middle_right", align: "left", size: "sm", bold: false, max_lines: 1 },
        { field: "due_date", enabled: true, position: "middle_right", align: "left", size: "sm", bold: false, max_lines: 1 },
      ],
    };
    let savedContent = "";

    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/settings") return new Response(JSON.stringify({}), { status: 200 });
        if (url === "/api/printers") return new Response(JSON.stringify({ printers: [] }), { status: 200 });
        if (url === "/api/label-templates" && (!init?.method || init.method === "GET")) {
          return new Response(
            JSON.stringify({
              templates: [
                { entity_type: "item", content: JSON.stringify(initialSpec), is_custom: true },
                { entity_type: "product", content: JSON.stringify(initialSpec), is_custom: false },
                { entity_type: "location", content: JSON.stringify(initialSpec), is_custom: false },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/label-templates/item" && init?.method === "PUT") {
          savedContent = (JSON.parse(String(init.body)) as { content: string }).content;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        }
        if (url === "/api/label-templates/preview") {
          return new Response(new Blob(["png"], { type: "image/png" }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 200 });
      })
    );

    const makePointer = (type: string, clientY: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperties(ev, {
        clientY: { value: clientY },
        pointerId: { value: 1 },
        button: { value: 0 },
        pointerType: { value: "mouse" },
      });
      return ev;
    };

    const mockRects = (container: HTMLElement, selector: string) => {
      container.querySelectorAll<HTMLElement>(selector).forEach((el, idx) => {
        vi.spyOn(el, "getBoundingClientRect").mockReturnValue({
          top: 100 + idx * 40,
          bottom: 140 + idx * 40,
          left: 0,
          right: 400,
          width: 400,
          height: 40,
          x: 0,
          y: 100 + idx * 40,
          toJSON: () => ({}),
        });
      });
    };

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });
    fireEvent.click(await screen.findByRole("button", { name: "Select Middle Right cell" }));

    const mobileList = await screen.findByTestId("label-elements-mobile-list");
    const desktopTable = screen.getByTestId("label-elements-desktop-table");

    // QR Code has no drag handle in either layout.
    expect(within(mobileList).queryByRole("button", { name: "Drag to reorder QR Code" })).not.toBeInTheDocument();
    expect(within(desktopTable).queryByRole("button", { name: "Drag to reorder QR Code" })).not.toBeInTheDocument();

    // Drag Due Date (pos 2) to top (pos 0) in mobile cards -> [due_date, product_name, item_name]
    mockRects(mobileList, "[data-testid^='label-mobile-field-']");
    fireEvent(within(mobileList).getByRole("button", { name: "Drag to reorder Due Date" }), makePointer("pointerdown", 200));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 105));
      window.dispatchEvent(makePointer("pointerup", 105));
    });
    expect(
      Array.from(mobileList.querySelectorAll("[data-testid^='label-mobile-field-']")).map((el) =>
        el.getAttribute("data-testid")
      )
    ).toEqual([
      "label-mobile-field-due_date",
      "label-mobile-field-product_name",
      "label-mobile-field-item_name",
    ]);

    // Drag Due Date (pos 0) to bottom (pos 2) in desktop table -> [product_name, item_name, due_date]
    mockRects(desktopTable, "[data-testid^='label-desktop-field-']");
    fireEvent(within(desktopTable).getByRole("button", { name: "Drag to reorder Due Date" }), makePointer("pointerdown", 120));
    act(() => {
      window.dispatchEvent(makePointer("pointermove", 215));
      window.dispatchEvent(makePointer("pointerup", 215));
    });
    expect(
      Array.from(desktopTable.querySelectorAll("[data-testid^='label-desktop-field-']")).map((el) =>
        el.getAttribute("data-testid")
      )
    ).toEqual([
      "label-desktop-field-product_name",
      "label-desktop-field-item_name",
      "label-desktop-field-due_date",
    ]);

    // Up button still works: move Due Date up -> [product_name, due_date, item_name]
    fireEvent.click(within(desktopTable).getByRole("button", { name: "Move Due Date up" }));
    fireEvent.click(screen.getByRole("button", { name: "Save Template" }));
    await waitFor(() => expect(savedContent).not.toBe(""));

    const parsed = JSON.parse(savedContent) as { fields: Array<{ field: string; position: string; enabled: boolean }> };
    // Other cell (location_name at index 1) and disabled field (freezer_badge at index 3) stay untouched in their exact slots.
    expect(parsed.fields.map((f) => f.field)).toEqual([
      "product_name",
      "location_name",
      "due_date",
      "freezer_badge",
      "item_name",
    ]);
  });

  it("persists device-local Scanner Camera preference (Auto | On | Off) without calling /api/auth/account", async () => {
    const fetchMock = vi.fn(async (_url: string) => new Response(JSON.stringify({ tokens: [] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    // Invalid stored value falls back cleanly to Auto
    window.localStorage.setItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY, "invalid-value");
    const { unmount } = renderSettings(MEMBER_USER);

    const group = screen.getByRole("radiogroup", { name: "Scanner camera" });
    expect(within(group).getByRole("radio", { name: "Auto" })).toHaveAttribute("aria-checked", "true");
    expect(within(group).getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "false");
    expect(within(group).getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "false");

    // Selecting Off persists locally without hitting /api/auth/account
    fireEvent.click(within(group).getByRole("radio", { name: "Off" }));
    expect(window.localStorage.getItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY)).toBe("off");
    expect(screen.getByText("Scanner camera preference saved for this device.")).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/auth/account"))).toBe(false);

    // Persists across remount / reload
    unmount();
    const { unmount: unmount2 } = renderSettings(MEMBER_USER);
    const reloadedGroup = screen.getByRole("radiogroup", { name: "Scanner camera" });
    expect(within(reloadedGroup).getByRole("radio", { name: "Off" })).toHaveAttribute("aria-checked", "true");

    // Selecting On works in Demo Mode and Home Assistant auth mode
    unmount2();
    const { unmount: unmount3 } = renderSettings(MEMBER_USER, { demoMode: true });
    const demoGroup = screen.getByRole("radiogroup", { name: "Scanner camera" });
    fireEvent.click(within(demoGroup).getByRole("radio", { name: "On" }));
    expect(window.localStorage.getItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY)).toBe("on");
    expect(within(demoGroup).getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");

    unmount3();
    renderSettings(MEMBER_USER, { authMode: "home_assistant" });
    const haGroup = screen.getByRole("radiogroup", { name: "Scanner camera" });
    expect(within(haGroup).getByRole("radio", { name: "On" })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(within(haGroup).getByRole("radio", { name: "Off" }));
    expect(window.localStorage.getItem(SCANNER_CAMERA_DEFAULT_STORAGE_KEY)).toBe("off");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/auth/account"))).toBe(false);
  });

  it("persists account language preference, resets to default, and handles demo mode locally", async () => {
    window.localStorage.removeItem(LANGUAGE_STORAGE_KEY);
    vi.spyOn(navigator, "languages", "get").mockReturnValue(["en-US"]);

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/api/auth/account") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        return Promise.resolve(
          new Response(JSON.stringify({ user: { ...MEMBER_USER, language: body.language } }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
        );
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <MemoryRouter initialEntries={["/settings"]}>
            <SettingsPage user={MEMBER_USER} />
          </MemoryRouter>
        </LanguageProvider>
      </QueryClientProvider>
    );

    const select = screen.getByRole("combobox", { name: "Language" });
    expect(select).toHaveValue("");
    fireEvent.change(select, { target: { value: "de" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/auth/account"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ language: "de" }),
        })
      )
    );
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("de");

    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/auth/account"),
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ language: "" }),
        })
      )
    );
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBeNull();

    unmount();
    fetchMock.mockClear();
    render(
      <QueryClientProvider client={qc}>
        <LanguageProvider>
          <MemoryRouter initialEntries={["/settings"]}>
            <SettingsPage user={MEMBER_USER} demoMode />
          </MemoryRouter>
        </LanguageProvider>
      </QueryClientProvider>
    );
    fireEvent.change(screen.getByRole("combobox", { name: "Language" }), { target: { value: "es" } });
    expect(window.localStorage.getItem(LANGUAGE_STORAGE_KEY)).toBe("es");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/api/auth/account"))).toBe(false);
  });

  it("saves admin default language and locks selector when env-managed", async () => {
    let settingsPayload = {
      base_url: "https://itemized.example.com",
      base_url_source: "db",
      base_url_configured: "https://itemized.example.com",
      timezone: "UTC",
      timezone_configured: "",
      due_date_average_count: 3,
      currency_code: "USD",
      default_language: "nl",
      default_language_source: "env",
      default_language_configured: "",
      oidc_issuer: "",
      oidc_client_id: "",
      oidc_has_secret: false,
      oidc_auto_provision: false,
      oidc_force: false,
      llm_provider: "",
      llm_model: "",
      llm_receipt_model: "",
      llm_base_url: "",
      llm_has_api_key: false,
    };

    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/api/settings") && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body));
        settingsPayload = { ...settingsPayload, ...body };
        return Promise.resolve(new Response(JSON.stringify(settingsPayload), { status: 200 }));
      }
      if (url.includes("/api/settings")) {
        return Promise.resolve(new Response(JSON.stringify(settingsPayload), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });
    const envSelect = await screen.findByRole("combobox", { name: "Household Language" });
    await waitFor(() => expect(envSelect).toHaveValue("nl"));
    expect(envSelect).toBeDisabled();
    expect(screen.getByText("Managed by DEFAULT_LANGUAGE environment variable")).toBeInTheDocument();

    unmount();
    settingsPayload = { ...settingsPayload, default_language: "", default_language_source: "auto" };
    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });
    const select = await screen.findByRole("combobox", { name: "Household Language" });
    expect(select).not.toBeDisabled();
    fireEvent.change(select, { target: { value: "fr" } });
    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining("/api/settings"),
        expect.objectContaining({
          method: "PATCH",
          body: expect.stringContaining('"default_language":"fr"'),
        })
      )
    );
  });

  it("locks Household Language selector for DEFAULT_LANGUAGE=auto and in Demo Mode", async () => {
    let settingsPayload = {
      base_url: "https://itemized.example.com",
      base_url_source: "db",
      base_url_configured: "https://itemized.example.com",
      timezone: "UTC",
      timezone_configured: "",
      due_date_average_count: 3,
      currency_code: "USD",
      default_language: "",
      default_language_source: "env",
      default_language_configured: "fr",
      oidc_issuer: "",
      oidc_client_id: "",
      oidc_has_secret: false,
      oidc_auto_provision: false,
      oidc_force: false,
      llm_provider: "",
      llm_model: "",
      llm_receipt_model: "",
      llm_base_url: "",
      llm_has_api_key: false,
    };

    let lastPatchBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn().mockImplementation((url: string, init?: RequestInit) => {
      if (url.includes("/api/settings") && init?.method === "PATCH") {
        lastPatchBody = JSON.parse(String(init.body)) as Record<string, unknown>;
        return Promise.resolve(new Response(JSON.stringify(settingsPayload), { status: 200 }));
      }
      if (url.includes("/api/settings")) {
        return Promise.resolve(new Response(JSON.stringify(settingsPayload), { status: 200 }));
      }
      return Promise.resolve(new Response(JSON.stringify({}), { status: 200 }));
    });
    vi.stubGlobal("fetch", fetchMock);

    // DEFAULT_LANGUAGE=auto locks selector to Auto with env notice.
    const { unmount } = renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=general" });
    const autoEnvSelect = await screen.findByRole("combobox", { name: "Household Language" });
    await waitFor(() => expect(autoEnvSelect).toHaveValue(""));
    expect(autoEnvSelect).toBeDisabled();
    expect(screen.getByText("Managed by DEFAULT_LANGUAGE environment variable")).toBeInTheDocument();

    // Demo Mode locks selector to Auto with demo notice and omits default_language on save.
    unmount();
    settingsPayload = { ...settingsPayload, default_language: "", default_language_source: "demo", default_language_configured: "" };
    renderSettings(ADMIN_USER, { demoMode: true, initialEntry: "/settings?tab=general" });
    const demoSelect = await screen.findByRole("combobox", { name: "Household Language" });
    await waitFor(() => expect(demoSelect).toHaveValue(""));
    expect(demoSelect).toBeDisabled();
    expect(
      screen.getByText("Locked in demo mode. Use Account → Language to preview other languages locally.")
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save General Settings" }));
    await waitFor(() => expect(lastPatchBody).not.toBeNull());
    expect(lastPatchBody).not.toHaveProperty("default_language");
  });
});

describe("Label Printing Defaults and Account Default Printer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
  });

  const PRINTER_A: PrinterRecord = {
    id: 1,
    name: "Kitchen QL",
    description: null,
    driver: "brother_ql_tcp",
    endpoint: "192.168.1.50:9100",
    printer_model: null,
    enabled: true,
    label_width_mm: 62,
    label_height_mm: 29,
    dpi: 300,
    media_type: "die_cut",
    rotation: 0,
    auto_detect_media: false,
  };

  const PRINTER_B: PrinterRecord = {
    id: 2,
    name: "Office PDF",
    description: null,
    driver: "browser_pdf",
    endpoint: "",
    printer_model: null,
    enabled: true,
    label_width_mm: 57.15,
    label_height_mm: 31.75,
    dpi: 300,
    media_type: "die_cut",
    rotation: 0,
    auto_detect_media: false,
  };

  it("hides household default printer and Default badge with a single printer while keeping Default Label Print Mode", async () => {
    let settingsPayload: Record<string, unknown> = {
      base_url: "https://itemized.example.com",
      base_url_source: "db",
      base_url_configured: "",
      timezone: "UTC",
      timezone_configured: "",
      due_date_average_count: 3,
      default_label_print_mode: "per_item",
      default_printer_id: null,
      oidc_issuer: "",
      oidc_client_id: "",
      oidc_has_secret: false,
      oidc_auto_provision: false,
      oidc_force: false,
      llm_provider: "",
      llm_model: "",
      llm_receipt_model: "",
      llm_base_url: "",
      llm_has_api_key: false,
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        settingsPayload = { ...settingsPayload, ...body };
        return new Response(JSON.stringify(settingsPayload), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(JSON.stringify(settingsPayload), { status: 200 });
      }
      if (url === "/api/printers") {
        return new Response(
          JSON.stringify({ printers: [PRINTER_A], network_printers_enabled: true }),
          { status: 200 }
        );
      }
      if (url === "/api/label-templates") {
        return new Response(JSON.stringify({ templates: [] }), { status: 200 });
      }
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({
            initialized: true,
            oidc_enabled: false,
            oidc_force: false,
            printers_enabled: true,
            default_label_print_mode: settingsPayload.default_label_print_mode,
            default_printer_id: null,
            available_printers: [{ id: 1, name: "Kitchen QL", driver: "brother_ql_tcp", label_width_mm: 62, label_height_mm: 29 }],
            user: ADMIN_USER,
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });

    const modeSelect = await screen.findByLabelText("Default Label Print Mode");
    expect(modeSelect).toHaveValue("per_item");
    expect(screen.queryByLabelText("Household Default Printer")).not.toBeInTheDocument();
    expect(screen.queryByText("Default")).not.toBeInTheDocument();

    fireEvent.change(modeSelect, { target: { value: "none" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/settings",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ default_label_print_mode: "none" }),
        })
      )
    );
    expect(await screen.findByText("Default label print mode saved.")).toBeInTheDocument();
  });

  it("shows Household Default Printer and moves Default badge when 2+ printers exist", async () => {
    let settingsPayload: Record<string, unknown> = {
      base_url: "https://itemized.example.com",
      base_url_source: "db",
      base_url_configured: "",
      timezone: "UTC",
      timezone_configured: "",
      due_date_average_count: 3,
      default_label_print_mode: "single",
      default_printer_id: 1,
      oidc_issuer: "",
      oidc_client_id: "",
      oidc_has_secret: false,
      oidc_auto_provision: false,
      oidc_force: false,
      llm_provider: "",
      llm_model: "",
      llm_receipt_model: "",
      llm_base_url: "",
      llm_has_api_key: false,
    };

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/settings" && init?.method === "PATCH") {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        settingsPayload = { ...settingsPayload, ...body };
        return new Response(JSON.stringify(settingsPayload), { status: 200 });
      }
      if (url === "/api/settings") {
        return new Response(JSON.stringify(settingsPayload), { status: 200 });
      }
      if (url === "/api/printers") {
        return new Response(
          JSON.stringify({ printers: [PRINTER_A, PRINTER_B], network_printers_enabled: true }),
          { status: 200 }
        );
      }
      if (url === "/api/label-templates") {
        return new Response(JSON.stringify({ templates: [] }), { status: 200 });
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderSettings(ADMIN_USER, { initialEntry: "/settings?tab=printing" });

    const printerSelect = await screen.findByLabelText("Household Default Printer");
    await waitFor(() => expect(printerSelect).toHaveValue("1"));
    expect(await screen.findByText("Default")).toBeInTheDocument();

    fireEvent.change(printerSelect, { target: { value: "2" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/settings",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ default_printer_id: 2 }),
        })
      )
    );
    expect(await screen.findByText("Household default printer saved.")).toBeInTheDocument();

    // Deleting a printer invalidates settings and auth-status queries.
    const deleteBtn = screen.getByRole("button", { name: "Delete Office PDF" });
    fireEvent.click(deleteBtn);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/printers/2", expect.objectContaining({ method: "DELETE" }))
    );
  });

  it("manages per-user Default Printer in Account Preferences with error revert, demo mode, and single-printer hiding", async () => {
    const availablePrinters = [
      { id: 1, name: "Kitchen QL", driver: "brother_ql_tcp", label_width_mm: 62, label_height_mm: 29 },
      { id: 2, name: "Office PDF", driver: "browser_pdf", label_width_mm: 57.15, label_height_mm: 31.75 },
    ];
    let failPatch = false;
    let statusPrinters = availablePrinters;

    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/auth/status") {
        return new Response(
          JSON.stringify({
            initialized: true,
            oidc_enabled: false,
            oidc_force: false,
            printers_enabled: true,
            default_label_print_mode: "per_item",
            default_printer_id: 1,
            available_printers: statusPrinters,
            user: MEMBER_USER,
          }),
          { status: 200 }
        );
      }
      if (url === "/api/auth/account" && init?.method === "PATCH") {
        if (failPatch) {
          return new Response(JSON.stringify({ error: "printer unavailable" }), { status: 422 });
        }
        const body = JSON.parse(String(init.body)) as { default_printer_id: number | null };
        return new Response(
          JSON.stringify({ user: { ...MEMBER_USER, default_printer_id: body.default_printer_id } }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    // Multi-printer member saves and clears preference, and reverts on API error.
    const { unmount } = renderSettings(MEMBER_USER, { initialEntry: "/settings" });
    const select = await screen.findByRole("combobox", { name: "Default Printer" });
    expect(select).toHaveValue("");
    expect(within(select).getByRole("option", { name: "Household default (Kitchen QL)" })).toBeInTheDocument();

    fireEvent.change(select, { target: { value: "2" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/account",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ default_printer_id: 2 }),
        })
      )
    );
    expect(await screen.findByText("Default printer saved.")).toBeInTheDocument();
    expect(select).toHaveValue("2");

    // Failed update reverts selector back to 2.
    failPatch = true;
    fireEvent.change(select, { target: { value: "" } });
    expect(await screen.findByText("printer unavailable")).toBeInTheDocument();
    expect(select).toHaveValue("2");

    // Successful clear sends null.
    failPatch = false;
    fireEvent.change(select, { target: { value: "" } });
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/auth/account",
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ default_printer_id: null }),
        })
      )
    );
    expect(select).toHaveValue("");

    // Demo mode updates locally without calling PATCH /api/auth/account.
    unmount();
    fetchMock.mockClear();
    const { unmount: unmountDemo } = renderSettings(MEMBER_USER, { demoMode: true, initialEntry: "/settings" });
    const demoSelect = await screen.findByRole("combobox", { name: "Default Printer" });
    fireEvent.change(demoSelect, { target: { value: "2" } });
    expect(await screen.findByText("Default printer updated locally for this session.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/auth/account", expect.anything());

    // Single printer hides Account Default Printer selector.
    unmountDemo();
    statusPrinters = [availablePrinters[0]];
    renderSettings(MEMBER_USER, { initialEntry: "/settings" });
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/auth/status", expect.any(Object)));
    expect(screen.queryByRole("combobox", { name: "Default Printer" })).not.toBeInTheDocument();
  });
});
