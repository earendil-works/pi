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
	const code = /[A-Z]/.test(upper)
		? `Key${upper}`
		: /[0-9]/.test(character)
			? `Digit${character}`
			: (Object.keys(CHARACTERS).find((name) => CHARACTERS[name] === character) ?? "");
	return { key: character, code, windowsVirtualKeyCode: VIRTUAL[character] ?? upper.charCodeAt(0), text: character };
}

/** `[Period]`, a key by its code in user-event's notation, as the character it writes (a US keyboard's). */
function byCharacter(keys: string): string {
	return keys.replace(/\[(\w+)\]/g, (_whole, code: string) => {
		// A key that writes nothing is named by its code already.
		if (NAMED[code] !== undefined) return `{${code}}`;
		const character = /^(?:Key|Digit)(.)$/.exec(code)?.[1]?.toLowerCase() ?? CHARACTERS[code];
		if (character === undefined) throw new Error(`keyboard: no key [${code}]`);
		return character;
	});
}
/** Those characters' key numbers, which are none of their own (`.` is Delete's). */
const VIRTUAL: Readonly<Record<string, number>> = {
	"`": 192,
	"\\": 220,
	"[": 219,
	"]": 221,
	",": 188,
	"=": 187,
	"-": 189,
	".": 190,
	"'": 222,
	";": 186,
	"/": 191,
};

/** The keys' codes that name no character of theirs, with it. */
const CHARACTERS: Readonly<Record<string, string>> = {
	Backquote: "`",
	Backslash: "\\",
	BracketLeft: "[",
	BracketRight: "]",
	Comma: ",",
	Equal: "=",
	Minus: "-",
	Period: ".",
	Quote: "'",
	Semicolon: ";",
	Slash: "/",
	Space: " ",
};

export type Point = { readonly x: number; readonly y: number };
export type MouseButton = "left" | "middle" | "right";
export type MouseEventType = "mouseMoved" | "mousePressed" | "mouseReleased";

/** The buttons as the browser counts those held. */
const BUTTONS = { none: 0, left: 1, right: 2, middle: 4 } as const;

export function input(browser: Browser) {
	return {
		/** One event of the mouse at a point: a move with `button` pressed or none, a press or a release of it. */
		mouse: async (type: MouseEventType, { x, y }: Point, button: MouseButton | "none"): Promise<void> => {
			await browser.call("Input.dispatchMouseEvent", {
				type,
				x,
				y,
				button,
				buttons: type === "mouseReleased" ? 0 : BUTTONS[button],
				clickCount: type === "mouseMoved" ? 0 : 1,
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
			for (const [part, name] of byCharacter(keys).matchAll(/\{([^}]+)\}|[\s\S]/g)) {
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
