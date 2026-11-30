// Per-browser colour scheme. "system" follows prefers-color-scheme. The resolved scheme is written to
// <html data-color-scheme>, which Elanor's design tokens key off (and <html data-theme>, kept from p2). The page's
// inline script (src/hosts/web.ts) sets both before styles load (no flash) from the same key.

import { useSyncExternalStore } from "react";

export type ThemePreference = "system" | "light" | "dark";

const KEY = "pi-theme";
const listeners = new Set<() => void>();
let preference: ThemePreference = "system";
let system: MediaQueryList | undefined;

function read(): ThemePreference {
	try {
		const value = localStorage.getItem(KEY);
		return value === "light" || value === "dark" ? value : "system";
	} catch {
		return "system";
	}
}

function apply(): void {
	const resolved = preference === "system" ? (system?.matches ? "dark" : "light") : preference;
	document.documentElement.dataset.theme = resolved;
	document.documentElement.dataset.colorScheme = resolved;
	// The browser bar takes the canvas colour of the resolved scheme.
	const canvas = getComputedStyle(document.documentElement).getPropertyValue("--semantic-color-background-canvas");
	if (canvas)
		for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.setAttribute("content", canvas);
}

function changed(): void {
	apply();
	for (const listener of listeners) listener();
}

/** Called once from main.tsx, before the first render. */
export function startTheme(): void {
	if (system) return;
	system = window.matchMedia("(prefers-color-scheme: dark)");
	preference = read();
	apply();
	system.addEventListener("change", apply);
	// Another tab of this origin changed the theme.
	window.addEventListener("storage", (event) => {
		if (event.key !== KEY && event.key !== null) return;
		preference = read();
		changed();
	});
}

export function setTheme(next: ThemePreference): void {
	preference = next;
	try {
		if (next === "system") localStorage.removeItem(KEY);
		else localStorage.setItem(KEY, next);
	} catch {}
	changed();
}

const subscribe = (listener: () => void) => {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
};

/** The chosen preference, re-rendering when it changes. */
export const useTheme = (): ThemePreference => useSyncExternalStore(subscribe, () => preference);
