"use client";

import { Moon, Sun } from "lucide-react";
import { useEffect, useState } from "react";

type ColorMode = "dark" | "light";

export function ThemeToggle() {
  const [mode, setMode] = useState<ColorMode>("dark");

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    if (current === "light" || current === "dark") setMode(current);
  }, []);

  function toggleMode() {
    const nextMode = mode === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = nextMode;
    document.documentElement.style.colorScheme = nextMode;
    setMode(nextMode);
    try {
      localStorage.setItem("barberos-color-mode", nextMode);
    } catch {
      // The selected mode still applies for this page when storage is blocked.
    }
  }

  const nextMode = mode === "dark" ? "light" : "dark";
  const Icon = mode === "dark" ? Sun : Moon;

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggleMode}
      aria-label={`Switch to ${nextMode} mode`}
      title={`Switch to ${nextMode} mode`}
    >
      <Icon size={16} aria-hidden="true" />
      <span>{mode === "dark" ? "Dark" : "Light"}</span>
    </button>
  );
}
