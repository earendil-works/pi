// The page's text size: three commands of the chrome, handled in its page hold (the page-level scope, so they work
// in every app that shows the chrome: target §21, "Commands and keys"). Bigger text and Smaller text (Cmd + and Cmd −,
// Ctrl off a Mac, with or without Shift; the numpad's + and − are the same keys; held, they go on) make the page's text
// and everything sized in rem bigger or smaller, as a browser's zoom does, and Actual text size (Cmd 0) brings it back.
// It scales the root font size, not the page's zoom, so CSS pixels stay the viewport's (the Mac app's safe areas are
// measured in them). The keys are the person's to change (the commands plugin's preference); the size is kept per
// device, in `localStorage`: a phone and a desktop want different sizes.

import {
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	type Command,
	TitleIcon,
	useCommand,
} from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef } from "react";
import { messages } from "./messages.ts";
import { chromePlugin } from "./plugin.ts";

/** The sizes a step goes through, as browsers have them. */
const STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const STORAGE = "pi-roam.chrome.text-size";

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

/** Bigger text: a step bigger; held, it goes on (Cmd + on a Mac, Ctrl + elsewhere, the numpad's + too). */
export const TextBigger: Command = {
	id: chromePlugin.id("text-bigger"),
	title: messages.message("textBigger"),
	icon: ArrowUpwardIcon,
	keys: ["mod+=", "mod+shift+="],
	repeats: true,
};

/** Smaller text: a step smaller; held, it goes on. */
export const TextSmaller: Command = {
	id: chromePlugin.id("text-smaller"),
	title: messages.message("textSmaller"),
	icon: ArrowDownwardIcon,
	keys: ["mod+-", "mod+shift+-"],
	repeats: true,
};

/** Actual text size: back to the page's own. */
export const TextReset: Command = {
	id: chromePlugin.id("text-reset"),
	title: messages.message("textReset"),
	icon: TitleIcon,
	keys: ["mod+0"],
};

/**
 * Applies the device's text size, follows another tab's change of it and handles the three commands, for the page's
 * life.
 */
export function TextSizeHold() {
	// The size the page shows: read and written by the commands' handlers only, never rendered.
	const scale = useRef(1);
	useLayoutEffect(() => {
		scale.current = stored();
		apply(scale.current);
		// Another tab of the same origin changed it.
		const onStorage = (event: StorageEvent) => {
			if (event.key !== STORAGE && event.key !== null) return;
			scale.current = stored();
			apply(scale.current);
		};
		window.addEventListener("storage", onStorage);
		// The size stays at the unmount: an apply of the chrome mounts the next hold, which sets it again, and the frame
		// takes the main area's position after this cleanup, so a size undone here would rewrap the content first and lose
		// the person's place (`test/entry-scroll-apply.test.ts`). A chrome gone for good leaves it until the page reloads.
		return () => window.removeEventListener("storage", onStorage);
	}, []);
	const change = (by: -1 | 0 | 1) => {
		scale.current = stepped(scale.current, by);
		apply(scale.current);
		keep(scale.current);
	};
	useCommand(TextBigger, () => change(1));
	useCommand(TextSmaller, () => change(-1));
	useCommand(TextReset, () => change(0));
	return null;
}
