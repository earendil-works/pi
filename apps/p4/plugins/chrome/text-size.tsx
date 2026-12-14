// The page's text size: Cmd + and Cmd − (Ctrl off a Mac) make the page's text and everything sized in rem bigger or
// smaller, as a browser's zoom does, and Cmd 0 brings it back. It scales the root font size, not the page's zoom, so CSS
// pixels stay the viewport's (the Mac app's safe areas are measured in them). Kept per device, in `localStorage`: a
// phone and a desktop want different sizes.

import { useLayoutEffect } from "react";

/** The sizes a step goes through, as browsers have them. */
const STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const STORAGE = "p4.chrome.text-size";

function stored(): number {
	try {
		const value = Number(localStorage.getItem(STORAGE));
		return STEPS.includes(value) ? value : 1;
	} catch {
		return 1;
	}
}

function keep(scale: number) {
	try {
		if (scale === 1) localStorage.removeItem(STORAGE);
		else localStorage.setItem(STORAGE, String(scale));
	} catch {
		// No storage: the size lasts for this page only.
	}
}

function apply(scale: number) {
	const root = document.documentElement;
	if (scale === 1) root.style.removeProperty("font-size");
	else root.style.fontSize = `${scale * 100}%`;
}

/** The step from `scale` one way (`by` 1 or −1), or back to 1 (`by` 0). */
function stepped(scale: number, by: -1 | 0 | 1): number {
	if (by === 0) return 1;
	const at = STEPS.indexOf(scale);
	const index = Math.min(STEPS.length - 1, Math.max(0, (at === -1 ? STEPS.indexOf(1) : at) + by));
	return STEPS[index] ?? 1;
}

/** Which way a key changes the size, if it is one of the shortcuts. */
function direction(event: KeyboardEvent): -1 | 0 | 1 | null {
	const mac = /Mac|iPhone|iPad/.test(navigator.platform);
	const modifier = mac ? event.metaKey && !event.ctrlKey : event.ctrlKey && !event.metaKey;
	if (!modifier || event.altKey) return null;
	switch (event.key) {
		case "=":
		case "+":
			return 1;
		case "-":
		case "_":
			return -1;
		case "0":
			return event.shiftKey ? null : 0;
		default:
			// A layout where the key's character differs: the physical keys.
			if (event.code === "Equal" || event.code === "NumpadAdd") return 1;
			if (event.code === "Minus" || event.code === "NumpadSubtract") return -1;
			return null;
	}
}

/** Applies the device's text size and follows the shortcuts, for the page's life. */
export function TextSizeHold() {
	useLayoutEffect(() => {
		let scale = stored();
		apply(scale);
		const onKey = (event: KeyboardEvent) => {
			const by = direction(event);
			if (by === null) return;
			event.preventDefault();
			scale = stepped(scale, by);
			apply(scale);
			keep(scale);
		};
		// Another tab of the same origin changed it.
		const onStorage = (event: StorageEvent) => {
			if (event.key !== STORAGE && event.key !== null) return;
			scale = stored();
			apply(scale);
		};
		window.addEventListener("keydown", onKey, { capture: true });
		window.addEventListener("storage", onStorage);
		// The size stays at the unmount: an apply of the chrome mounts the next hold, which sets it again, and the frame
		// takes the main area's position after this cleanup, so a size undone here would rewrap the content first and lose
		// the person's place (`test/entry-scroll-apply.test.ts`). A chrome gone for good leaves it until the page reloads.
		return () => {
			window.removeEventListener("keydown", onKey, { capture: true });
			window.removeEventListener("storage", onStorage);
		};
	}, []);
	return null;
}
