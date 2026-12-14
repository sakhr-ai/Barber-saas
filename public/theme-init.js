(function () {
  try {
    var mode = localStorage.getItem("barberos-color-mode");
    if (mode === "light" || mode === "dark") {
      document.documentElement.dataset.theme = mode;
      document.documentElement.style.colorScheme = mode;
    }
  } catch {
    // Keep the server-rendered dark default when browser storage is unavailable.
  }
})();
