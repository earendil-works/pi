// The keyboard of a component test's page: `page.user.keyboard`'s text, in user-event's notation, as the key events a US
// keyboard gives. `a` presses a key; `{Enter}` one by its name, `[Period]` by its code; `{Shift>}` holds it down,
// `{/Shift}` lets it go; `{a>3}` holds it until it repeated twice (three presses, the later ones repeats), `{a>3/}` lets
// it go then; `{{` and `[[` are the characters. A key held stays down for what comes after, presses of the mouse too.

import type { Browser } from "../browser.ts";

/** A key as DevTools takes it. */
type Key = {
	readonly key: string;
	readonly code: string;
	readonly windowsVirtualKeyCode: number;
	readonly text?: string;
	readonly isKeypad?: true;
};

/** One key's part of what is typed: pressed `times`, and let go after or not; `0`: only let go. */
type Stroke = { readonly key: Key; readonly times: number; readonly release: boolean };

const MODIFIERS: Readonly<Record<string, number>> = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };

/** The keys held down on a page now, by what each is. */
export type HeldKeys = Map<string, Key>;

/** The modifiers among `held`, as DevTools takes them with any event. */
export function modifiersOf(held: HeldKeys): number {
	return [...held.keys()].reduce((all, key) => all | (MODIFIERS[key] ?? 0), 0);
}

/** Lets go of every key `held`. */
export async function letGo(browser: Browser, held: HeldKeys): Promise<void> {
	for (const [name, { text: _text, ...bare }] of held) {
		held.delete(name);
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...bare, modifiers: modifiersOf(held) });
	}
}

/** Types `keys` on `browser`'s page, over the keys `held` there, which it changes. */
export async function typeKeys(browser: Browser, keys: string, held: HeldKeys): Promise<void> {
	for (const { key, times, release } of strokesOf(keys)) {
		// Shift held: what a US keyboard makes of the key.
		const { text, ...bare } = modifiersOf(held) & 8 ? shiftedOf(key) : key;
		for (let press = 0; press < times; press++) {
			held.set(key.key, key);
			const modifiers = modifiersOf(held);
			// Ctrl, Alt or Meta held: the key is a command's and writes nothing.
			const typed = modifiers & ~8 || text === undefined ? {} : { text };
			const event = { type: "keyDown", ...bare, ...typed, autoRepeat: press > 0, modifiers };
			await browser.call("Input.dispatchKeyEvent", event);
		}
		if (!release) continue;
		held.delete(key.key);
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...bare, modifiers: modifiersOf(held) });
	}
}

/**
 * Types `text` a character at a time, each as a key press, over the keys `held`: braces and brackets are characters here.
 */
export async function typeText(browser: Browser, text: string, held: HeldKeys): Promise<void> {
	const modifiers = modifiersOf(held);
	const writes = (modifiers & ~8) === 0;
	for (const character of text) {
		const key = keyOf(character);
		const { text: _text, ...bare } = key;
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...(writes ? key : bare), modifiers });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...bare, modifiers });
	}
}

/** What `keys` presses, in order. */
export function strokesOf(keys: string): readonly Stroke[] {
	const parts = keys.matchAll(
		/([{[])\1|\{(\/?)(.[^}>/]*)(?:>(\d*)(\/?))?\}|\[(\/?)(\w+)(?:>(\d*)(\/?))?\]|([\s\S])/gu,
	);
	return [...parts].map(([part, twice, , name, , , , code, , , character]) => {
		if (twice !== undefined || character !== undefined) {
			if (character === "{" || character === "[") throw new Error(`keyboard: ${part} opens no key in ${keys}`);
			return { key: keyOf(twice ?? character!), times: 1, release: true };
		}
		const key = name === undefined ? byCode(code!) : (NAMED[name] ?? keyOf(name));
		if (/^[{[]\/./.test(part) && part !== "{/}") return { key, times: 0, release: true };
		const held = />(\d*)(\/?)[}\]]$/.exec(part);
		return { key, times: Number(held?.[1] || 1), release: held === null || held[2] === "/" };
	});
}

/** The key that writes `character`, or is named so. */
function keyOf(character: string): Key {
	if ([...character].length > 1) throw new Error(`keyboard: no key {${character}}`);
	const upper = character.toUpperCase();
	const unshifted = SHIFTED[character] ?? character;
	const code = /^[A-Z]$/.test(upper)
		? `Key${upper}`
		: /^[0-9]$/.test(unshifted)
			? `Digit${unshifted}`
			: (Object.keys(CHARACTERS).find((name) => CHARACTERS[name] === unshifted) ?? "");
	const windowsVirtualKeyCode = VIRTUAL[unshifted] ?? unshifted.toUpperCase().charCodeAt(0);
	return { key: character, code, windowsVirtualKeyCode, text: character };
}

/** `key` with Shift held: its other character, where it writes one. */
function shiftedOf(key: Key): Key {
	if (key.text === undefined || key.text === "\r" || key.isKeypad) return key;
	const other = Object.keys(SHIFTED).find((shifted) => SHIFTED[shifted] === key.key) ?? key.key.toUpperCase();
	return { ...key, key: other, text: other };
}

function byCode(code: string): Key {
	const named = Object.values(NAMED).find((key) => key.code === code);
	if (named !== undefined) return named;
	const keypad = KEYPAD[code] ?? /^Numpad(\d)$/.exec(code)?.[1];
	if (keypad !== undefined)
		return {
			key: keypad === "\r" ? "Enter" : keypad,
			code,
			windowsVirtualKeyCode: KEYPAD_VIRTUAL[keypad] ?? 96 + Number(keypad),
			text: keypad,
			isKeypad: true,
		};
	const character = /^(?:Key|Digit)(.)$/.exec(code)?.[1]?.toLowerCase() ?? CHARACTERS[code];
	if (character === undefined) throw new Error(`keyboard: no key [${code}]`);
	return keyOf(character);
}

/** The keys that have a name of their own. */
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
			["ContextMenu", "ContextMenu", 93],
			["F10", "F10", 121],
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

/** The codes that name no character of theirs, with it. */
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

/** What Shift makes of a key's character, with that. */
const SHIFTED: Readonly<Record<string, string>> = Object.fromEntries(
	[...'~!@#$%^&*()_+{}|:"<>?'].map((shifted, at) => [shifted, "`1234567890-=[]\\;',./"[at]!]),
);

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

/** The keypad's codes beside its digits', with what they write; and those characters' key numbers there. */
const KEYPAD: Readonly<Record<string, string>> = {
	NumpadAdd: "+",
	NumpadSubtract: "-",
	NumpadMultiply: "*",
	NumpadDivide: "/",
	NumpadDecimal: ".",
	NumpadEnter: "\r",
};
const KEYPAD_VIRTUAL: Readonly<Record<string, number>> = { "*": 106, "+": 107, "-": 109, ".": 110, "/": 111, "\r": 13 };
