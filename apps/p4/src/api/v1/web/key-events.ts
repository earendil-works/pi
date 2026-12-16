// Key presses as the page reads them, against key names as written (`shared/key-names.ts`; target §21, "Commands and
// keys"): which device key `mod` is (Cmd on a Mac, Ctrl elsewhere), a press's name (a letter or digit by the layout's
// `event.key`, else by its place, `event.code`, as a non-Latin layout or Option on a Mac gives; a symbol by its place,
// the numpad's + and − as `=` and `-`; a named key by `event.key`), whether a step is that press, the press written as a
// person writes it (the log's line, the editor's recording), and a key written for people ("⇧⌘T", "Ctrl+Shift+T"), as
// text or as its parts, one per key cap.
// Browser only, but pure but for `appleDevice`.

import type { KeyCap, KeyStep, KeySteps } from "../shared/key-names.ts";

/** One key press: the device modifiers held, its name (none for a key no name says) and its place. */
export type Pressed = {
	readonly meta: boolean;
	readonly ctrl: boolean;
	readonly alt: boolean;
	readonly shift: boolean;
	readonly name: string | undefined;
	readonly code: string;
};

/**
 * A step's parts as this device writes them, one per key cap: its modifiers in the device's order, then its key, and the
 * text written between two of them.
 */
export type StepParts = {
	readonly modifiers: readonly string[];
	readonly key: string;
	/** "" on a Mac (symbols side by side), "+" elsewhere. */
	readonly separator: string;
};

/** Apple's platforms as `navigator.platform` names them (`MacIntel`, `iPhone`, `iPad`). */
const APPLE = /^(Mac|iPhone|iPad|iPod)/;

/** Whether this device is Apple's (Cmd is `mod`, Ctrl is `ctrl`), as the browser says. */
export function appleDevice(): boolean {
	return APPLE.test(navigator.platform);
}

/** Whether `key` (an `event.key`) is a modifier: pressed alone, it is no step. */
export function isModifierKey(key: string): boolean {
	return MODIFIER_KEYS.has(key);
}

/** The keys that are only modifiers. */
const MODIFIER_KEYS: ReadonlySet<string> = new Set([
	"Meta",
	"Control",
	"Alt",
	"AltGraph",
	"Shift",
	"CapsLock",
	"Fn",
	"FnLock",
	"OS",
	"Super",
	"Hyper",
]);

/** The press `event` is (a modifier alone is none: `isModifierKey`). */
export function pressedOf(event: KeyboardEvent): Pressed {
	return {
		meta: event.metaKey,
		ctrl: event.ctrlKey,
		alt: event.altKey,
		shift: event.shiftKey,
		name: nameOf(event.key, event.code),
		code: event.code,
	};
}

/** One letter or digit, as `event.key` gives one (lowered). */
const LETTER_OR_DIGIT = /^[a-z0-9]$/;

/** The named keys by `event.key`. */
const NAMED_KEYS: ReadonlyMap<string, string> = new Map([
	["Escape", "escape"],
	["Enter", "enter"],
	["Tab", "tab"],
	[" ", "space"],
	["Backspace", "backspace"],
	["Delete", "delete"],
	["Insert", "insert"],
	["Home", "home"],
	["End", "end"],
	["PageUp", "pageUp"],
	["PageDown", "pageDown"],
	["ArrowUp", "up"],
	["ArrowDown", "down"],
	["ArrowLeft", "left"],
	["ArrowRight", "right"],
	...Array.from({ length: 12 }, (_, at) => [`F${at + 1}`, `f${at + 1}`] as const),
]);

/** Key names by place (`event.code`): the letters and digits a layout labels otherwise, the symbols, the numpad's ±. */
const PLACES: ReadonlyMap<string, string> = new Map([
	...Array.from("abcdefghijklmnopqrstuvwxyz", (letter) => [`Key${letter.toUpperCase()}`, letter] as const),
	...Array.from("0123456789", (digit) => [`Digit${digit}`, digit] as const),
	["Backquote", "`"],
	["Minus", "-"],
	["Equal", "="],
	["BracketLeft", "["],
	["BracketRight", "]"],
	["Backslash", "\\"],
	["Semicolon", ";"],
	["Quote", "'"],
	["Comma", ","],
	["Period", "."],
	["Slash", "/"],
	["NumpadAdd", "="],
	["NumpadSubtract", "-"],
]);

/** A press's key name: a letter or digit by the layout, a named key by its key, else by its place. */
function nameOf(key: string, code: string): string | undefined {
	const lower = key.toLowerCase();
	if (LETTER_OR_DIGIT.test(lower)) return lower;
	return NAMED_KEYS.get(key) ?? PLACES.get(code);
}

/** Whether `pressed` is `step` on this device (`apple`): the same device modifiers, and its name or its place. */
export function stepMatches(step: KeyStep, pressed: Pressed, apple: boolean): boolean {
	const wanted = deviceModifiers(step, apple);
	if (wanted.meta !== pressed.meta || wanted.ctrl !== pressed.ctrl) return false;
	if (wanted.alt !== pressed.alt || wanted.shift !== pressed.shift) return false;
	return step.key.kind === "name" ? step.key.name === pressed.name : step.key.code === pressed.code;
}

/** The device modifiers `step` asks for: on a Mac `mod` and `super` are Cmd; elsewhere `mod` and `ctrl` are Ctrl. */
export function deviceModifiers(step: KeyStep, apple: boolean): Omit<Pressed, "name" | "code"> {
	return apple
		? { meta: step.mod || step.super, ctrl: step.ctrl, alt: step.alt, shift: step.shift }
		: { meta: step.super, ctrl: step.mod || step.ctrl, alt: step.alt, shift: step.shift };
}

/**
 * The index key of `step` on this device: its device modifiers and its key, the same text for every way of writing one
 * press (`ctrl+t` and `mod+t` off a Mac), so the bindings index finds a press with one lookup by name, one by place.
 */
export function stepIndexKey(step: KeyStep, apple: boolean): string {
	return indexKey(deviceModifiers(step, apple), step.key);
}

/** The index keys of `pressed`: by its name (none without one) and by its place. */
export function pressedIndexKeys(pressed: Pressed): { readonly byName: string | undefined; readonly byCode: string } {
	return {
		byName: pressed.name === undefined ? undefined : indexKey(pressed, { kind: "name", name: pressed.name }),
		byCode: indexKey(pressed, { kind: "code", code: pressed.code }),
	};
}

function indexKey(modifiers: Omit<Pressed, "name" | "code">, key: KeyCap): string {
	const held = `${modifiers.meta ? "M" : ""}${modifiers.ctrl ? "C" : ""}${modifiers.alt ? "A" : ""}${modifiers.shift ? "S" : ""}`;
	return key.kind === "name" ? `${held}:${key.name}` : `${held}[${key.code}]`;
}

/**
 * `pressed` as a person writes it on this device: on a Mac Cmd as `mod` and Ctrl as `ctrl`, elsewhere Ctrl as `mod`
 * and the Windows key as `super`; a key no name says by its place (`[IntlBackslash]`).
 */
export function pressedStep(pressed: Pressed, apple: boolean): KeyStep {
	return {
		mod: apple ? pressed.meta : pressed.ctrl,
		ctrl: apple && pressed.ctrl,
		alt: pressed.alt,
		shift: pressed.shift,
		super: !apple && pressed.meta,
		key: pressed.name === undefined ? { kind: "code", code: pressed.code } : { kind: "name", name: pressed.name },
	};
}

/** `steps` written for people on this device: "⇧⌘T", "⌘K ⌘S" on a Mac; "Ctrl+Shift+T", "Ctrl+K Ctrl+S" elsewhere. */
export function keyLabel(steps: KeySteps, apple: boolean): string {
	return steps
		.map((step) => {
			const parts = stepParts(step, apple);
			return [...parts.modifiers, parts.key].join(parts.separator);
		})
		.join(" ");
}

/** `step`'s parts on this device (`apple`): on a Mac ⌃⌥⇧⌘ and the key's sign; elsewhere Ctrl, Alt, Shift, Super, the key. */
export function stepParts(step: KeyStep, apple: boolean): StepParts {
	return apple
		? { modifiers: appleModifiers(step), key: capLabel(step.key, APPLE_CAPS), separator: "" }
		: { modifiers: otherModifiers(step), key: capLabel(step.key, OTHER_CAPS), separator: "+" };
}

/** A step's modifiers as Apple's menus write them, in their order: ⌃⌥⇧⌘. */
function appleModifiers(step: KeyStep): string[] {
	const held: string[] = [];
	if (step.ctrl) held.push("⌃");
	if (step.alt) held.push("⌥");
	if (step.shift) held.push("⇧");
	if (step.mod || step.super) held.push("⌘");
	return held;
}

/** A step's modifiers as other systems write them, in their order: Ctrl, Alt, Shift, Super. */
function otherModifiers(step: KeyStep): string[] {
	const held: string[] = [];
	if (step.mod || step.ctrl) held.push("Ctrl");
	if (step.alt) held.push("Alt");
	if (step.shift) held.push("Shift");
	if (step.super) held.push("Super");
	return held;
}

/** Key caps both kinds of device share. */
const SHARED_CAPS: readonly (readonly [string, string])[] = [
	["space", "Space"],
	["insert", "Insert"],
	["home", "Home"],
	["end", "End"],
	["pageUp", "PgUp"],
	["pageDown", "PgDn"],
	["up", "↑"],
	["down", "↓"],
	["left", "←"],
	["right", "→"],
	["escape", "Esc"],
];

/** A Mac's key caps (its menus' signs). */
const APPLE_CAPS: ReadonlyMap<string, string> = new Map([
	...SHARED_CAPS,
	["enter", "↩"],
	["tab", "⇥"],
	["backspace", "⌫"],
	["delete", "⌦"],
]);

/** Other systems' key caps (words). */
const OTHER_CAPS: ReadonlyMap<string, string> = new Map([
	...SHARED_CAPS,
	["enter", "Enter"],
	["tab", "Tab"],
	["backspace", "Backspace"],
	["delete", "Delete"],
]);

/** A key's cap: its label where the device has one, else its name in capitals; a place by the key it is on a US keyboard. */
function capLabel(key: KeyCap, caps: ReadonlyMap<string, string>): string {
	const name = key.kind === "name" ? key.name : PLACES.get(key.code);
	if (name === undefined) return key.kind === "code" ? key.code : "";
	return caps.get(name) ?? name.toUpperCase();
}
