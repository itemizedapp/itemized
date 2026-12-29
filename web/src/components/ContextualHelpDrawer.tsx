import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, ExternalLink, X } from "lucide-react";
import type { HelpPage } from "../generated/help";
import { withBaseInHTML, withoutBase } from "../basePath";

interface HelpBundle {
  HELP_VERSION: string;
  HELP_PAGES: HelpPage[];
  HELP_SCREEN_MAP: Record<string, string>;
}

interface ContextualHelpDrawerProps {
  target: { kind: "screen" | "slug"; value: string };
  onNavigateSlug: (slug: string) => void;
  onClose: () => void;
}

export const ContextualHelpDrawer: React.FC<ContextualHelpDrawerProps> = ({
  target,
  onNavigateSlug,
  onClose,
}) => {
  const { t } = useTranslation();
  const [bundle, setBundle] = useState<HelpBundle | null>(null);

  useEffect(() => {
    let mounted = true;
    import("../generated/help").then((mod) => {
      if (mounted) {
        setBundle({
          HELP_VERSION: mod.HELP_VERSION,
          HELP_PAGES: mod.HELP_PAGES,
          HELP_SCREEN_MAP: mod.HELP_SCREEN_MAP,
        });
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [onClose]);

  const resolvedSlug =
    bundle && target.kind === "screen"
      ? bundle.HELP_SCREEN_MAP[target.value] || "get-started/getting-started"
      : target.value;

  const page = bundle?.HELP_PAGES.find((p) => p.slug === resolvedSlug) ?? bundle?.HELP_PAGES[0];

  const handleContentClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const anchor = (e.target as HTMLElement).closest("a");
    if (!anchor) return;
    const href = anchor.getAttribute("href") || "";
    const logical = withoutBase(href);
    if (logical.startsWith("/help/")) {
      e.preventDefault();
      const nextSlug = logical.slice("/help/".length).split("#")[0];
      if (nextSlug) onNavigateSlug(nextSlug);
    } else if (/^https?:\/\//i.test(href)) {
      anchor.setAttribute("target", "_blank");
      anchor.setAttribute("rel", "noopener noreferrer");
    }
  };

  return (
    <aside
      role="complementary"
      aria-label={t("help.drawer.ariaLabel")}
      data-testid="contextual-help-drawer"
      className="fixed inset-x-0 bottom-0 z-[70] flex max-h-[82dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] text-slate-800 shadow-2xl dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 nav:inset-y-0 nav:left-auto nav:right-0 nav:max-h-none nav:w-[26rem] nav:rounded-none nav:border-l nav:border-t-0 nav:pb-0"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
        <div className="flex min-w-0 items-center gap-2">
          <BookOpen className="h-4 w-4 shrink-0 text-indigo-600 dark:text-indigo-400" />
          <span className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {page ? page.title : t("help.drawer.fallbackTitle")}
          </span>
        </div>
        <div className="flex items-center gap-2">
          {page && (
            <Link
              to={`/help/${page.slug}`}
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-indigo-700 hover:bg-slate-100 hover:text-indigo-800 dark:text-indigo-300 dark:hover:bg-slate-800 dark:hover:text-indigo-200"
            >
              {t("help.drawer.fullView")} <ExternalLink className="h-3 w-3" />
            </Link>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label={t("help.drawer.closeAriaLabel")}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div tabIndex={0} className="flex-1 overflow-y-auto px-4 py-4">
        {!bundle || !page ? (
          <p className="text-sm text-slate-600 dark:text-slate-400">{t("help.drawer.loading")}</p>
        ) : (
          <article className="help-prose space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
            <p className="text-xs text-slate-600 dark:text-slate-300">{page.summary}</p>
            <div
              onClick={handleContentClick}
              dangerouslySetInnerHTML={{ __html: withBaseInHTML(page.html) }}
            />
          </article>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-800 px-4 py-2.5 text-xs text-slate-400">
        <span>{bundle ? t("help.drawer.offlineGuideVersion", { version: bundle.HELP_VERSION }) : t("help.drawer.offlineGuide")}</span>
        <Link to="/help" onClick={onClose} className="font-medium text-indigo-300 hover:underline">
          {t("help.drawer.openUserGuide")}
        </Link>
      </div>
    </aside>
  );
};
