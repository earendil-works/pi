// Real input for a component test's page: DevTools' input events, a key's description from its name.

import type { Browser } from "../browser.ts";

type Key = {
	readonly key: string;
	readonly code: string;
	readonly windowsVirtualKeyCode: number;
	readonly text?: string;
};
const MODIFIERS: Readonly<Record<string, number>> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
const NAMED: Readonly<Record<string, Key>> = Object.fromEntries(
	(
		[
			["Enter", "Enter", 13, "\r"],
			["Escape", "Escape", 27],
			["Tab", "Tab", 9],
			["Backspace", "Backspace", 8],
			["Delete", "Delete", 46],
			["ArrowDown", "ArrowDown", 40],
			["ArrowUp", "ArrowUp", 38],
			["ArrowLeft", "ArrowLeft", 37],
			["ArrowRight", "ArrowRight", 39],
			["Home", "Home", 36],
			["End", "End", 35],
			["PageUp", "PageUp", 33],
			["PageDown", "PageDown", 34],
			[" ", "Space", 32, " "],
			["Control", "ControlLeft", 17],
			["Shift", "ShiftLeft", 16],
			["Alt", "AltLeft", 18],
			["Meta", "MetaLeft", 91],
		] as const
	).map(([key, code, windowsVirtualKeyCode, text]) => [
		key,
		{ key, code, windowsVirtualKeyCode, ...(text === undefined ? {} : { text }) },
	]),
);

function keyOf(character: string): Key {
	const upper = character.toUpperCase();
	const code = /[A-Z]/.test(upper) ? `Key${upper}` : /[0-9]/.test(character) ? `Digit${character}` : "";
	return { key: character, code, windowsVirtualKeyCode: upper.charCodeAt(0), text: character };
}

export function input(browser: Browser) {
	return {
		mouse: async (action: "click" | "move", { x, y }: { x: number; y: number }): Promise<void> => {
			for (const type of action === "click" ? ["mouseMoved", "mousePressed", "mouseReleased"] : ["mouseMoved"])
				await browser.call("Input.dispatchMouseEvent", {
					type,
					x,
					y,
					...(type === "mouseMoved"
						? {}
						: { button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 }),
				});
		},
		/** Types `text` a character at a time, each as a key press (braces are characters here). */
		text: async (text: string): Promise<void> => {
			for (const character of text) {
				const { text: typed, ...key } = keyOf(character);
				await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, text: typed });
				await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
			}
		},
		keys: async (keys: string): Promise<void> => {
			let modifiers = 0;
			for (const [part, name] of keys.matchAll(/\{([^}]+)\}|[\s\S]/g)) {
				if (name === undefined) {
					const key = keyOf(part);
					const { text, ...rest } = key;
					await browser.call("Input.dispatchKeyEvent", {
						type: "keyDown",
						...rest,
						...(modifiers & ~8 ? {} : { text }),
						modifiers,
					});
					await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...rest, modifiers });
					continue;
				}
				const bare = name.replace(/^\/|>$/g, "");
				const key = NAMED[bare] ?? keyOf(bare);
				if (!name.startsWith("/")) {
					modifiers |= MODIFIERS[bare] ?? 0;
					await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key, modifiers });
				}
				if (!name.endsWith(">")) {
					modifiers &= ~(MODIFIERS[bare] ?? 0);
					const { text: _text, ...rest } = key;
					await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...rest, modifiers });
				}
			}
		},
	};
}
