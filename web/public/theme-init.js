(function () {
  try {
    var pref = localStorage.getItem("itemized_theme") || "system";
    var isDark =
      pref === "dark" ||
      (pref !== "light" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", isDark);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", isDark ? "#0f172a" : "#ffffff");
  } catch (e) {}
})();
