// The page's text size: Cmd + and Cmd − (Ctrl off a Mac) make the page's text and everything sized in rem bigger or
// smaller, as a browser's zoom does, and Cmd 0 brings it back. It scales the root font size, not the page's zoom, so CSS
// pixels stay the viewport's (the Mac app's safe areas are measured in them). Kept per person on this device, a stored
// page slot: a phone and a desktop want different sizes. Another tab's change shows here from this tab's next page
// load (slots don't follow other tabs).

import { usePageSlot } from "@earendil-works/p4/v1/web";
import { useLayoutEffect } from "react";
import { chromeWeb } from "./web-plugin.ts";

/** The sizes a step goes through, as browsers have them. */
const STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];

/** The person's size on this device: one of the steps. */
const TextSize = chromeWeb.pageSlot("text-size", {
	initial: 1,
	stored: {
		version: 1,
		// A record read back (a trust boundary): one of the steps, else none.
		parse: (value) => (typeof value === "number" && STEPS.includes(value) ? value : undefined),
	},
});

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

/** Applies the person's text size on this device and follows the shortcuts, for the page's life. */
export function TextSizeHold() {
	const [scale, setScale] = usePageSlot(TextSize);
	// The size stays at the unmount: an apply of the chrome mounts the next hold, which sets it again, and the frame
	// takes the main area's position after this cleanup, so a size undone here would rewrap the content first and lose
	// the person's place (`test/entry-scroll-apply.test.ts`). A chrome gone for good leaves it until the page reloads.
	useLayoutEffect(() => apply(scale), [scale]);
	useLayoutEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			const by = direction(event);
			if (by === null) return;
			event.preventDefault();
			setScale((before) => stepped(before, by));
		};
		window.addEventListener("keydown", onKey, { capture: true });
		return () => window.removeEventListener("keydown", onKey, { capture: true });
	}, [setScale]);
	return null;
}
