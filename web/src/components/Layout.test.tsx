import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout, useMobileDock } from "./Layout";
import { clearSavedScrollPositions, resetLastInventoryUrl } from "../scrollRestore";

const LocationEcho = () => {
  const loc = useLocation();
  return <div data-testid="current-url">{loc.pathname + loc.search}</div>;
};

describe("Layout sidebar hierarchy & filter toggle", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    clearSavedScrollPositions();
    resetLastInventoryUrl();
  });

  it("renders indented short names and toggles off an already-selected location filter", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [
                { id: 1, name: "Kitchen", parent_id: null, is_freezer: false, hierarchy_name: "Kitchen" },
                { id: 2, name: "Fridge", parent_id: 1, is_freezer: false, hierarchy_name: "Kitchen > Fridge" },
                { id: 3, name: "Chest Freezer", parent_id: null, is_freezer: true, hierarchy_name: "Chest Freezer" },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=in_stock"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Verify custom brand logo renders in sidebar
    expect(screen.getAllByTestId("brand-logo").length).toBeGreaterThanOrEqual(1);

    // Wait for indented short name "Fridge" (not "Kitchen > Fridge")
    const fridgeLink = await waitFor(() => screen.getByRole("link", { name: "Fridge" }));
    expect(screen.queryByText("Kitchen > Fridge")).not.toBeInTheDocument();
    expect(fridgeLink.style.paddingLeft).toBe("24px");

    // Verify freezer icon matches the muted location pin icon color (not sky blue)
    const freezerLink = screen.getByRole("link", { name: "Chest Freezer" });
    const snowflake = freezerLink.querySelector("svg.lucide-snowflake");
    expect(snowflake).not.toBeNull();
    expect(snowflake?.getAttribute("class")).toContain("text-slate-400");
    expect(snowflake?.getAttribute("class")).toContain("dark:text-slate-500");
    expect(snowflake?.getAttribute("class")).not.toContain("text-sky-400");

    // First click selects location_id=2
    fireEvent.click(fridgeLink);
    expect(screen.getByTestId("current-url").textContent).toBe("/?status=in_stock&location_id=2");

    // Second click on already-selected Fridge clears location_id while keeping status=in_stock
    fireEvent.click(fridgeLink);
    expect(screen.getByTestId("current-url").textContent).toBe("/?status=in_stock");

    // Verify shell uses dynamic viewport height, top safe-area inset, and solid fixed mobile header for iOS
    const header = screen.getByRole("banner");
    expect(header.className).toContain("fixed");
    expect(header.className).toContain("inset-x-0");
    expect(header.className).toContain("top-0");
    expect(header.className).toContain("z-30");
    expect(header.className).toContain("nav:static");
    expect(header.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(header.className).toContain("bg-slate-900");
    expect(header.className).not.toContain("backdrop-blur");
    expect(header.className).not.toContain("bg-slate-900/70");
    expect(header.parentElement?.className).toContain("pt-[calc(4rem+env(safe-area-inset-top))]");
    expect(header.parentElement?.className).toContain("nav:pt-0");
    expect(header.closest("div.h-dvh")).not.toBeNull();
    const main = screen.getByRole("main");
    expect(main.className).toContain("overflow-x-hidden");
    expect(main.className).toContain("overflow-y-auto");

    // Verify mobile bottom dock expands height for bottom safe-area inset instead of squishing inside fixed h-16
    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(mobileNav.className).toContain("h-[calc(4rem+env(safe-area-inset-bottom))]");
    expect(mobileNav.className).toContain("pb-[env(safe-area-inset-bottom)]");
    expect(mobileNav.className).not.toMatch(/\bh-16\b/);

    // Verify sidebar footer includes bottom safe-area inset padding for mobile drawer
    const settingsLink = screen.getByRole("link", { name: "a@b.com" });
    const sidebarFooter = settingsLink.closest("div.border-t");
    expect(sidebarFooter?.className).toContain("pb-[calc(0.75rem+env(safe-area-inset-bottom))]");
  });

  it("renders the demo banner full-width above the logo and header on desktop and mobile, including with the drawer open", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "demo@itemizedapp.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            demoMode={true}
            demoResetAt={new Date(Date.now() + 25 * 60 * 1000).toISOString()}
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const banner = screen.getByTestId("demo-banner");
    const header = screen.getByRole("banner");
    const root = banner.closest("div.h-dvh");

    // Full-width opaque banner that absorbs the safe-area inset.
    expect(root?.className).toContain("flex-col");
    expect(banner.className).toContain("bg-amber-50");
    expect(banner.className).toContain("dark:bg-amber-950");
    expect(banner.className).toContain("pt-[calc(0.375rem+env(safe-area-inset-top))]");
    expect(banner.parentElement).toBe(root);

    // Banner comes before the header and the desktop sidebar logo.
    expect(banner.compareDocumentPosition(header) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const bannersBefore = screen.getAllByTestId("brand-logo");
    expect(bannersBefore.length).toBeGreaterThanOrEqual(1);
    for (const logo of bannersBefore) {
      expect(banner.compareDocumentPosition(logo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(banner.contains(logo)).toBe(false);
    }

    // In demo mode the header sits statically below the banner rather than fixed.
    expect(header.className).not.toContain("fixed");
    expect(header.className).not.toContain("pt-[env(safe-area-inset-top)]");
    expect(header.className).toContain("static");
    expect(header.className).toContain("h-16");

    // Opening the mobile drawer keeps it anchored below the banner.
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const logosWithDrawer = screen.getAllByTestId("brand-logo");
    const drawerLogo = logosWithDrawer.find((logo) => logo.closest("div.absolute") !== null);
    expect(drawerLogo).toBeDefined();
    const drawer = drawerLogo!.closest("div.absolute") as HTMLElement;
    expect(drawer.className).toContain("inset-0");
    expect(drawer.className).toContain("z-50");
    expect(banner.compareDocumentPosition(drawer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(banner.contains(drawer)).toBe(false);
  });

  it("preserves the fixed mobile header and fixed drawer when demoMode is false", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByTestId("demo-banner")).not.toBeInTheDocument();
    expect(screen.getByRole("banner").className).toContain("fixed");
    fireEvent.click(screen.getByRole("button", { name: "Open navigation" }));
    const logos = screen.getAllByTestId("brand-logo");
    const drawerLogo = logos.find((logo) => logo.closest("div.fixed.inset-0.z-50") !== null);
    expect(drawerLogo).toBeDefined();
  });

  it("closes Quick Search and Keyboard Shortcuts modals on backdrop click while keeping them open on inside clicks", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ products: [], status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Open Quick Search modal
    const searchButtons = screen.getAllByRole("button", { name: /Search/i });
    fireEvent.click(searchButtons[0]);
    const searchDialog = screen.getByRole("dialog", { name: "Quick Search" });
    const searchInput = screen.getByPlaceholderText("Search products...");

    fireEvent.mouseDown(searchInput);
    fireEvent.click(searchInput);
    expect(screen.getByRole("dialog", { name: "Quick Search" })).toBeInTheDocument();

    fireEvent.mouseDown(searchDialog);
    fireEvent.click(searchDialog);
    expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();

    // Open Keyboard Shortcuts modal via "?" key
    fireEvent.keyDown(window, { key: "?" });
    const helpDialog = screen.getByRole("dialog", { name: "Keyboard Shortcuts" });
    const helpHeading = screen.getByText("Keyboard Shortcuts");

    fireEvent.mouseDown(helpHeading);
    fireEvent.click(helpHeading);
    expect(screen.getByRole("dialog", { name: "Keyboard Shortcuts" })).toBeInTheDocument();

    fireEvent.mouseDown(helpDialog);
    fireEvent.click(helpDialog);
    expect(screen.queryByRole("dialog", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();
  });

  it("renders grounded header underline tabs on / and /shopping, pure-action bottom docks, and omits the dock on /settings and /help", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        if (url === "/api/shopping") {
          return new Response(
            JSON.stringify({
              shopping: {
                store_layout: null,
                groups: [],
                dismissed_items: [],
                cart_items: [],
                put_away_items: [],
                counts: { to_buy: 2, in_cart: 1, needs_details: 0, put_away: 0 },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/?status=overdue"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const workspaceNav = screen.getByRole("navigation", { name: "Workspace navigation" });
    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });

    // On "/": top header shows Inventory (indigo underline) | Shopping (badge 3); bottom dock is pure full-width Scan
    const badge = await within(workspaceNav).findByTestId("mobile-header-shopping-badge");
    expect(badge).toHaveTextContent("3");
    const headerInventoryOnList = within(workspaceNav).getByRole("link", { name: "Inventory" });
    const headerShoppingOnList = within(workspaceNav).getByRole("link", { name: /Shopping/i });
    expect(headerInventoryOnList).toHaveAttribute("aria-current", "page");
    expect(headerInventoryOnList.className).toContain("border-indigo-600");
    expect(headerShoppingOnList).not.toHaveAttribute("aria-current");
    expect(headerShoppingOnList.className).toContain("border-transparent");
    expect(headerShoppingOnList).toHaveAttribute("href", "/shopping");

    expect(mobileNav).toHaveClass("grid-cols-1");
    expect(within(mobileNav).getByRole("button", { name: "Scan" }).className).toContain("bg-indigo-600");
    expect(within(mobileNav).queryByRole("link", { name: "Inventory" })).not.toBeInTheDocument();
    expect(within(mobileNav).queryByRole("link", { name: /Shopping/i })).not.toBeInTheDocument();
    expect(within(mobileNav).queryByRole("link", { name: "Search" })).not.toBeInTheDocument();

    // Clicking Shopping in the mobile top header navigates to /shopping and activates emerald underline; Inventory remembers /?status=overdue
    fireEvent.click(headerShoppingOnList);
    expect(screen.getByTestId("current-url").textContent).toBe("/shopping");
    const shoppingNav = screen.getByRole("navigation", { name: "Workspace navigation" });
    const headerShoppingActive = within(shoppingNav).getByRole("link", { name: /Shopping/i });
    const headerInventoryReturn = within(shoppingNav).getByRole("link", { name: "Inventory" });
    expect(headerShoppingActive).toHaveAttribute("aria-current", "page");
    expect(headerShoppingActive.className).toContain("border-emerald-600");
    expect(headerInventoryReturn).toHaveAttribute("href", "/?status=overdue");

    // Tapping top-header Inventory returns to /?status=overdue
    fireEvent.click(headerInventoryReturn);
    expect(screen.getByTestId("current-url").textContent).toBe("/?status=overdue");

    unmount();

    // On "/locations": header shows title (no Workspace navigation tabs) and bottom dock stays full-width Scan
    const { unmount: unmountLocations } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/locations"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Locations"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Locations" })).toBeInTheDocument();
    const locBottomNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(locBottomNav).toHaveClass("grid-cols-1");
    expect(within(locBottomNav).getByRole("button", { name: "Scan" }).className).toContain("bg-indigo-600");
    expect(within(locBottomNav).queryByRole("link", { name: "Inventory" })).not.toBeInTheDocument();
    expect(within(locBottomNav).queryByRole("link", { name: "Search" })).not.toBeInTheDocument();
    unmountLocations();

    // On "/settings": header shows title, bottom dock is omitted completely, and main omits extra bottom dock clearance padding
    const { unmount: unmountSettings } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/settings"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Settings"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("main").className).not.toContain("pb-[calc(5rem+env(safe-area-inset-bottom))]");
    unmountSettings();

    // On "/shopping/stores": header shows title and bottom dock is omitted completely
    const { unmount: unmountStores } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shopping/stores"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Stores"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByRole("navigation", { name: "Workspace navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Stores" })).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("main").className).not.toContain("pb-[calc(5rem+env(safe-area-inset-bottom))]");
    unmountStores();

    // On "/help": bottom dock and header contextual Help button are omitted
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/help"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="User Guide"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByRole("heading", { name: "User Guide" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Help for this screen" })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
    expect(screen.getByRole("main").className).not.toContain("pb-[calc(5rem+env(safe-area-inset-bottom))]");
  });

  it("retains the chosen Scan mode across closes and reloads while resetting transient state", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(
            JSON.stringify({
              locations: [{ id: 1, name: "Fridge", parent_id: null, is_freezer: false, hierarchy_name: "Fridge" }],
            }),
            { status: 200 }
          );
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        if (url === "/api/scan/resolve") {
          return new Response(JSON.stringify({ kind: "unknown", barcode: "049000028904" }), { status: 200 });
        }
        return new Response(JSON.stringify({ status_counts: {}, products: [] }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Open Scan, switch to Consume, trigger unknown barcode association state
    const scanButtons = screen.getAllByRole("button", { name: "Scan" });
    fireEvent.click(scanButtons[0]);
    fireEvent.click(screen.getByRole("button", { name: "Consume" }));

    const scanInput = screen.getByLabelText("Barcode or search input");
    fireEvent.change(scanInput, { target: { value: "049000028904" } });
    fireEvent.submit(scanInput.closest("form")!);
    await waitFor(() => expect(screen.getByText(/Unrecognized barcode 049000028904/)).toBeInTheDocument());

    // Close and reopen via Scan -> stays in Consume mode, transient banner/association cleared
    fireEvent.click(screen.getByRole("button", { name: "Close scanner" }));
    fireEvent.click(scanButtons[0]);

    expect(screen.getByRole("button", { name: "Consume" }).className).toContain("border-amber-600");
    expect(screen.queryByText(/Unrecognized barcode 049000028904/)).not.toBeInTheDocument();

    // Unmount and remount Layout (simulating browser reload) -> Scan still opens in Consume mode
    unmount();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    fireEvent.click(screen.getAllByRole("button", { name: "Scan" })[0]);
    expect(screen.getByRole("button", { name: "Consume" }).className).toContain("border-amber-600");
  });

  it("renders demo banner with reset countdown and hides logout button when demoMode is active", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const futureReset = new Date(Date.now() + 25 * 60 * 1000).toISOString();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "demo@itemizedapp.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            demoMode={true}
            demoResetAt={futureReset}
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const banner = screen.getByTestId("demo-banner");
    expect(banner).toBeInTheDocument();
    expect(banner.textContent).toContain("Demo Mode");
    expect(banner.textContent).toMatch(/resets in \d+m/i);
    expect(screen.queryByRole("button", { name: "Logout" })).not.toBeInTheDocument();
  });

  it("uses the Home Assistant display name and hides Logout in home_assistant mode", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") {
          return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        }
        if (url === "/api/categories") {
          return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        }
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{
              id: 1,
              email: "ha-user@home-assistant.local",
              role: "admin",
              display_name: "Alice Example",
              username: "alice",
              created_at: "",
              updated_at: "",
            }}
            onLogout={() => {}}
            title="Inventory"
            authMode="home_assistant"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getAllByText("Alice Example").length).toBeGreaterThan(0);
    expect(screen.queryByText("ha-user@home-assistant.local")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Logout" })).not.toBeInTheDocument();
  });

  it("drives keyboard shortcuts modal from KEYBOARD_SHORTCUTS and navigates to /help on g ?", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <LocationEcho />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.getByRole("button", { name: "Help for this screen" })).toBeInTheDocument();

    // Press '?' to open Keyboard Shortcuts modal
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByRole("heading", { name: "Keyboard Shortcuts" })).toBeInTheDocument();
    expect(screen.getByText("g ?")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open User Guide/i })).toHaveAttribute("href", "/help");

    // Close modal with Escape
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("heading", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();

    // Press 'g' then '?' to navigate to /help (header Help button hides on /help)
    fireEvent.keyDown(window, { key: "g" });
    fireEvent.keyDown(window, { key: "?" });
    expect(screen.getByTestId("current-url").textContent).toBe("/help");
    expect(screen.queryByRole("button", { name: "Help for this screen" })).not.toBeInTheDocument();
  });

  it("omits the header contextual Help button on /help/* subroutes", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/help/use/inventory"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="User Guide"
          >
            <div>Article</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(screen.queryByRole("button", { name: "Help for this screen" })).not.toBeInTheDocument();
  });

  it("aligns sidebar footer User Guide and account settings links with matching padding, icons, and active states", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/help"]}>
          <Layout
            user={{ id: 1, email: "very.long.user.email@example.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="User Guide"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const userGuideLink = screen.getByRole("link", { name: "User Guide" });
    const settingsLink = screen.getByRole("link", { name: "very.long.user.email@example.com" });
    const logoutBtn = screen.getByRole("button", { name: "Logout" });
    const sidebarFooter = settingsLink.closest("div.border-t");

    for (const cls of ["px-2", "py-1.5", "rounded-lg", "gap-2"]) {
      expect(userGuideLink.className).toContain(cls);
      expect(settingsLink.className).toContain(cls);
    }
    expect(settingsLink.className).toContain("min-w-0");
    expect(settingsLink.className).toContain("flex-1");
    expect(userGuideLink.querySelector("svg")?.getAttribute("class")).toContain("shrink-0");
    expect(userGuideLink.querySelector("svg")?.getAttribute("class")).toContain("lucide-book-open");
    expect(settingsLink.querySelector("svg")?.getAttribute("class")).toContain("shrink-0");
    expect(logoutBtn.className).toContain("shrink-0");
    expect(sidebarFooter?.className).toContain("pb-[calc(0.75rem+env(safe-area-inset-bottom))]");

    // On /help: User Guide is active, Settings is inactive
    expect(userGuideLink.className).toContain("bg-indigo-600/20");
    expect(userGuideLink.className).toContain("text-indigo-300");
    expect(settingsLink.className).not.toContain("bg-indigo-600/20");

    unmount();

    // On /settings: Settings is active, User Guide is inactive
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/settings"]}>
          <Layout
            user={{ id: 1, email: "very.long.user.email@example.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Settings"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const userGuideLinkOnSettings = screen.getByRole("link", { name: "User Guide" });
    const settingsLinkOnSettings = screen.getByRole("link", { name: "very.long.user.email@example.com" });
    expect(settingsLinkOnSettings.className).toContain("bg-indigo-600/20");
    expect(settingsLinkOnSettings.className).toContain("text-indigo-300");
    expect(userGuideLinkOnSettings.className).not.toContain("bg-indigo-600/20");
  });

  it("shows the unified Shopping sidebar link with a live badge and defaults Scan to cart on /shopping", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        if (url === "/api/shopping") {
          return new Response(
            JSON.stringify({
              shopping: {
                store_layout: null,
                groups: [],
                dismissed_items: [],
                cart_items: [],
                put_away_items: [],
                counts: { to_buy: 2, in_cart: 1, needs_details: 0, put_away: 0 },
              },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/shopping"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "member", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Shopping"
          >
            <div>Main Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const sidebar = screen.getByRole("complementary");
    const badge = await within(sidebar).findByTestId("active-shopping-badge");
    expect(badge).toHaveTextContent("3");
    expect(screen.queryByRole("link", { name: /Shopping List/i })).not.toBeInTheDocument();
    const shoppingLink = within(sidebar).getByRole("link", { name: /Shopping/i });
    expect(shoppingLink).toHaveAttribute("href", "/shopping");

    // Verify Shopping sits between Scan and Quick Search in the sidebar
    const scanBtn = within(sidebar).getByRole("button", { name: "Scan" });
    const quickSearchBtn = within(sidebar).getByRole("button", { name: /Quick Search/i });
    expect(scanBtn.compareDocumentPosition(shoppingLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(shoppingLink.compareDocumentPosition(quickSearchBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Opening Scan on /shopping defaults Purchase destination to Add to Cart
    fireEvent.click(scanBtn);
    expect(await screen.findByRole("radio", { name: "Add to Cart" })).toHaveAttribute("aria-checked", "true");
  });

  it("uses grid-cols-1 for custom mobileDock content and restores grid-cols-3 when cleared", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const DockHarness = () => {
      const { setMobileDock } = useMobileDock();
      return (
        <div>
          <button
            type="button"
            onClick={() => setMobileDock(<div data-testid="custom-dock">Custom Dock</div>)}
          >
            Take over dock
          </button>
          <button type="button" onClick={() => setMobileDock(null)}>
            Restore dock
          </button>
        </div>
      );
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "member", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
          >
            <DockHarness />
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
    expect(mobileNav).toHaveClass("grid-cols-1");
    expect(within(mobileNav).getByRole("button", { name: "Scan" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Take over dock" }));
    expect(mobileNav).toHaveClass("grid-cols-1");
    expect(mobileNav).not.toHaveClass("grid-cols-2");
    expect(screen.getByTestId("custom-dock")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Restore dock" }));
    expect(mobileNav).toHaveClass("grid-cols-1");
    expect(within(mobileNav).getByRole("button", { name: "Scan" })).toBeInTheDocument();
    expect(screen.queryByTestId("custom-dock")).not.toBeInTheDocument();
  });

  it("provides a 1-tap mobile top-header Quick Search trigger across main routes without changing the bottom dock", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ products: [], status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const routes = [
      { path: "/", title: "Inventory", expectDock: true },
      { path: "/shopping", title: "Shopping", expectDock: true },
      { path: "/locations", title: "Locations", expectDock: true },
      { path: "/settings", title: "Settings", expectDock: false },
    ];

    for (const route of routes) {
      const { unmount } = render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[route.path]}>
            <Layout
              user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
              onLogout={() => {}}
              title={route.title}
            >
              <div>Main Content</div>
            </Layout>
          </MemoryRouter>
        </QueryClientProvider>
      );

      const header = screen.getByRole("banner");
      const mobileSearchBtn = within(header).getByRole("button", { name: "Quick Search" });
      expect(mobileSearchBtn.className).toContain("nav:hidden");

      fireEvent.click(mobileSearchBtn);
      expect(screen.getByRole("dialog", { name: "Quick Search" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Close Quick Search" }));
      expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();

      if (route.expectDock) {
        const mobileNav = screen.getByRole("navigation", { name: "Mobile navigation" });
        expect(mobileNav).toHaveClass("grid-cols-1");
        expect(within(mobileNav).getByRole("button", { name: "Scan" })).toBeInTheDocument();
      } else {
        expect(screen.queryByRole("navigation", { name: "Mobile navigation" })).not.toBeInTheDocument();
      }

      unmount();
    }
  });

  it("supports Cmd+K, Ctrl+K, and / shortcuts, suppresses / while typing, shows shortcut in help modal, and navigates with arrow keys and Enter", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        if (url.startsWith("/api/products?status=all&q=")) {
          return new Response(
            JSON.stringify({
              products: [
                {
                  id: 7,
                  name: "Leftovers",
                  category_id: 1,
                  category_name: "Prepared Food",
                  default_location_id: 1,
                  default_location_name: "Kitchen",
                  next_location_name: "Freezer",
                  in_stock_count: 2,
                  matched_item_names: ["Chicken Tortilla Soup"],
                  on_shopping_list: false,
                  low_stock: false,
                  due_soon: false,
                  overdue: false,
                },
                {
                  id: 8,
                  name: "Tortilla Chips",
                  category_id: 2,
                  category_name: "Snacks",
                  default_location_id: 2,
                  default_location_name: "Pantry",
                  in_stock_count: 1,
                  on_shopping_list: true,
                  low_stock: true,
                  low_stock_amount: 1,
                  due_soon: false,
                  overdue: false,
                },
              ],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/locations"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Locations"
          >
            <div>
              <input aria-label="Inline filter" />
              <LocationEcho />
            </div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Shortcuts modal documents Quick Search
    fireEvent.keyDown(window, { key: "?" });
    const helpDialog = screen.getByRole("dialog", { name: "Keyboard Shortcuts" });
    expect(within(helpDialog).getByText("Quick Search")).toBeInTheDocument();
    expect(within(helpDialog).getByText("Cmd/Ctrl+K or /")).toBeInTheDocument();

    // "/" is suppressed when typing in an input, while Cmd+K toggles Quick Search even from an input
    const inlineInput = screen.getByLabelText("Inline filter");
    fireEvent.keyDown(inlineInput, { key: "/" });
    expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();

    fireEvent.keyDown(inlineInput, { key: "k", metaKey: true });
    expect(screen.getByRole("dialog", { name: "Quick Search" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Keyboard Shortcuts" })).not.toBeInTheDocument();

    // Pressing Cmd+K again closes Quick Search
    fireEvent.keyDown(window, { key: "k", metaKey: true });
    expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();

    // Ctrl+K also toggles Quick Search open and closed
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    expect(screen.getByRole("dialog", { name: "Quick Search" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();
    expect(screen.getByTestId("current-url").textContent).toBe("/locations");

    // "/" outside inputs opens Quick Search; navigate results with ArrowDown + Enter
    fireEvent.keyDown(window, { key: "/" });
    const searchInput = screen.getByPlaceholderText("Search products...");
    fireEvent.change(searchInput, { target: { value: "tortilla" } });

    const options = await screen.findAllByRole("option");
    expect(options[0]).toHaveTextContent("Leftovers · Chicken Tortilla Soup");
    expect(options[1]).toHaveTextContent("Tortilla Chips");

    fireEvent.keyDown(searchInput, { key: "ArrowDown" });
    expect(options[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(searchInput, { key: "Enter" });

    expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();
    expect(screen.getByTestId("current-url").textContent).toBe("/products/8");

    // Scanning an itemized QR URL in Quick Search closes the modal and navigates straight to /go/{i,p,l}/{token}
    fireEvent.keyDown(window, { key: "/" });
    const qrInput = screen.getByPlaceholderText("Search products...");
    fireEvent.change(qrInput, { target: { value: "https://itemized.local/go/i/42" } });
    fireEvent.keyDown(qrInput, { key: "Enter" });

    expect(screen.queryByRole("dialog", { name: "Quick Search" })).not.toBeInTheDocument();
    expect(screen.getByTestId("current-url").textContent).toBe("/go/i/42");
  });

  it("shows admin-only sidebar update indicator with per-version localStorage dismissal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/locations") return new Response(JSON.stringify({ locations: [] }), { status: 200 });
        if (url === "/api/categories") return new Response(JSON.stringify({ categories: [] }), { status: 200 });
        return new Response(JSON.stringify({ status_counts: {} }), { status: 200 });
      })
    );

    const update = {
      latest_version: "1.18.0",
      release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.18.0",
    };

    // Non-admin member never sees indicator.
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { unmount: unmountMember } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 2, email: "m@b.com", role: "member", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            updateAvailable={update}
          >
            <div>Main</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.queryByTestId("sidebar-update-indicator")).not.toBeInTheDocument();
    unmountMember();

    // Demo mode never sees indicator.
    const { unmount: unmountDemo } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "demo@itemizedapp.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            demoMode={true}
            updateAvailable={update}
          >
            <div>Main</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.queryByTestId("sidebar-update-indicator")).not.toBeInTheDocument();
    unmountDemo();

    // Admin sees indicator and can dismiss for that specific version.
    const { unmount: unmountAdmin } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            updateAvailable={update}
          >
            <div>Main</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    const indicator = screen.getByTestId("sidebar-update-indicator");
    expect(within(indicator).getByRole("link", { name: /v1\.18\.0 available/i })).toHaveAttribute("href", "/settings?tab=general");
    fireEvent.click(within(indicator).getByRole("button", { name: "Dismiss update notification" }));
    expect(window.localStorage.getItem("itemized_dismissed_update_version")).toBe("1.18.0");
    expect(screen.queryByTestId("sidebar-update-indicator")).not.toBeInTheDocument();
    unmountAdmin();

    // Remounting with same version stays hidden.
    const { unmount: unmountSame } = render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            updateAvailable={update}
          >
            <div>Main</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.queryByTestId("sidebar-update-indicator")).not.toBeInTheDocument();
    unmountSame();

    // Newer version reappears automatically.
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Inventory"
            updateAvailable={{ latest_version: "1.19.0", release_url: "https://github.com/itemizedapp/itemized/releases/tag/v1.19.0" }}
          >
            <div>Main</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );
    expect(screen.getByTestId("sidebar-update-indicator")).toHaveTextContent("v1.19.0 available");
  });

  it("defers splitPane overflow-hidden and p-0 to lg (1024px) while keeping nav bottom padding at 896px", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={["/settings"]}>
          <Layout
            user={{ id: 1, email: "a@b.com", role: "admin", created_at: "", updated_at: "" }}
            onLogout={() => {}}
            title="Settings"
            splitPane
          >
            <div>Settings Content</div>
          </Layout>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const main = screen.getByRole("main");
    expect(main).toHaveClass("nav:pb-6", "lg:overflow-hidden", "lg:p-0", "lg:pb-0");
    expect(main.className).not.toContain("md:overflow-hidden");
    expect(main.className).not.toContain("md:p-0");
  });
});
