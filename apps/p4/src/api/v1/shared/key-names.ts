// Key names as declarations, a person's changes and the Pi's `keybindings.json` write them (target §21, "Commands and
// keys"): one step or two in a row, one space between (`mod+shift+t`, `mod+k mod+s`); a step is its modifiers in any
// order, then one key. Modifiers: `mod` (Cmd on a Mac, Ctrl elsewhere), `ctrl` (the Control key), `alt` (Option on a
// Mac), `shift`, `super` (the Windows key); written back in the order mod, ctrl, alt, shift, super. Keys: `a`-`z`,
// `0`-`9`, the named keys (`escape`, `enter`, `pageUp`, `f1`-`f12`, the arrows, ...), the unshifted symbols
// `` ` - = [ ] \ ; ' , . / ``, or a physical key by its code, `[KeyA]`, compared with `event.code` as it is. Read case
// blind, written back as listed. Browser-safe and pure: the page matches events against what this reads, and the
// commands plugin's server checks a file's keys with it.

/** A step's modifiers, as written: which device key each means is the page's to decide (`mod` per device). */
export type KeyModifiers = {
	readonly mod: boolean;
	readonly ctrl: boolean;
	readonly alt: boolean;
	readonly shift: boolean;
	readonly super: boolean;
};

/** A step's key: by its name (a letter or digit as the layout labels it, a symbol or named key by place), or its code. */
export type KeyCap =
	| { readonly kind: "name"; readonly name: string }
	| { readonly kind: "code"; readonly code: string };

/** One step: modifiers and one key. */
export type KeyStep = KeyModifiers & { readonly key: KeyCap };

/** A key: one step, or two pressed one after the other. */
export type KeySteps = readonly [KeyStep] | readonly [KeyStep, KeyStep];

/** A key as written, read: its steps and its text written back, or why it is none. */
export type ParsedKey =
	| { readonly kind: "key"; readonly steps: KeySteps; readonly text: string }
	| { readonly kind: "invalid"; readonly reason: string };

/** Reads `text` as a key (see the file's head): modifiers in any order, case blind. */
export function parseKey(text: string): ParsedKey {
	const parts = text.trim().split(/\s+/);
	const [firstText = "", secondText] = parts;
	if (firstText === "" || parts.length > 2) return invalid(`"${text}" is not one or two steps`);
	const first = parseStep(firstText);
	if (first.kind === "invalid") return first;
	if (secondText === undefined) return { kind: "key", steps: [first.step], text: stepText(first.step) };
	const second = parseStep(secondText);
	if (second.kind === "invalid") return second;
	const steps: KeySteps = [first.step, second.step];
	return { kind: "key", steps, text: keyText(steps) };
}

/** `steps` written back: modifiers in the order mod, ctrl, alt, shift, super, the key as listed, one space between. */
export function keyText(steps: KeySteps): string {
	return steps.map(stepText).join(" ");
}

/** The modifiers in the order they are written back. */
const MODIFIERS = ["mod", "ctrl", "alt", "shift", "super"] as const;

/** One step written back. */
export function stepText(step: KeyStep): string {
	const parts: string[] = [];
	for (const modifier of MODIFIERS) if (step[modifier]) parts.push(modifier);
	parts.push(step.key.kind === "name" ? step.key.name : `[${step.key.code}]`);
	return parts.join("+");
}

/** A function key's name. */
const FUNCTION_KEY = /^f([1-9]|1[0-2])$/;

/** Whether `step` is a plain key: none of `mod`, `ctrl`, `alt`, `super` (Shift alone stays plain), and no `f1`-`f12`. */
export function isPlainStep(step: KeyStep): boolean {
	if (step.mod || step.ctrl || step.alt || step.super) return false;
	return !(step.key.kind === "name" && FUNCTION_KEY.test(step.key.name));
}

function invalid(reason: string): ParsedKey {
	return { kind: "invalid", reason };
}

/** Every key name, as written back, by its lower case. */
const NAMES: ReadonlyMap<string, string> = new Map(
	[
		..."abcdefghijklmnopqrstuvwxyz0123456789",
		..."`-=[]\\;',./",
		"escape",
		"enter",
		"tab",
		"space",
		"backspace",
		"delete",
		"insert",
		"home",
		"end",
		"pageUp",
		"pageDown",
		"up",
		"down",
		"left",
		"right",
		...Array.from({ length: 12 }, (_, at) => `f${at + 1}`),
	].map((name) => [name.toLowerCase(), name]),
);

/** One step's text read: its modifiers (each once) and its key, the last part after a `+`. */
function parseStep(
	part: string,
): { readonly kind: "step"; readonly step: KeyStep } | Extract<ParsedKey, { kind: "invalid" }> {
	const pieces = part.split("+");
	const keyPiece = pieces.pop() ?? "";
	const modifiers = { mod: false, ctrl: false, alt: false, shift: false, super: false };
	for (const piece of pieces) {
		const modifier = MODIFIERS.find((name) => name === piece.toLowerCase());
		if (modifier === undefined) return { kind: "invalid", reason: `"${piece}" in "${part}" is no modifier` };
		if (modifiers[modifier]) return { kind: "invalid", reason: `"${part}" holds ${modifier} twice` };
		modifiers[modifier] = true;
	}
	const code = /^\[([A-Za-z][A-Za-z0-9]*)\]$/.exec(keyPiece);
	if (code !== null) return { kind: "step", step: { ...modifiers, key: { kind: "code", code: code[1] ?? "" } } };
	const name = NAMES.get(keyPiece.toLowerCase());
	if (name === undefined) return { kind: "invalid", reason: `"${keyPiece}" in "${part}" is no key` };
	return { kind: "step", step: { ...modifiers, key: { kind: "name", name } } };
}
