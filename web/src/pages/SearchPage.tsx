import React, { useCallback } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { QuickSearchContent } from "../components/QuickSearch";
import { restoreMainScrollPosition, saveMainScrollPosition } from "../scrollRestore";

export const SearchPage: React.FC = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const query = searchParams.get("q") || "";
  const currentSearchUrl = `${location.pathname}${location.search}`;

  const handleQueryChange = useCallback(
    (value: string) => {
      const next = new URLSearchParams(searchParams);
      if (value) {
        next.set("q", value);
      } else {
        next.delete("q");
      }
      setSearchParams(next, { replace: true });
    },
    [searchParams, setSearchParams]
  );

  const handleResultsSettled = useCallback(() => {
    restoreMainScrollPosition(currentSearchUrl);
  }, [currentSearchUrl]);

  return (
    <div
      data-testid="search-page-box"
      className="mx-auto w-full max-w-xl rounded-xl border border-slate-200 bg-white focus-within:border-indigo-500 dark:border-slate-800 dark:bg-slate-900"
    >
      <QuickSearchContent
        mode="page"
        query={query}
        onQueryChange={handleQueryChange}
        onResultsSettled={handleResultsSettled}
        onSelectProduct={(p) => {
          saveMainScrollPosition(currentSearchUrl);
          navigate(`/products/${p.id}`, {
            state: { from: currentSearchUrl },
          });
        }}
        onNavigate={(path) => {
          navigate(path);
        }}
      />
    </div>
  );
};
