// What typing into a terminal's hidden field did, as a terminal sees it, and the key a character typed with the key
// row's sticky Ctrl or Alt stands for. Pure: the field's controller (`keyboard-input.ts`) sends what these answer.

import type { KeyInput } from "./ghostty.ts";

/** What a change of the field did: `deleted` characters before the cursor go (Backspaces), then `inserted` is typed. */
export type TypedChange = { readonly deleted: number; readonly inserted: string };

/**
 * What changing the field from `before` to `after` did. Everything from the first changed character is retyped, so a
 * correction of an earlier word works without moving the cursor. Characters are code points, as a line editor deletes
 * them; a newline is Enter (CR). Gboard correcting "teh" to "the ": 2 deleted, "he " inserted.
 */
export function typedChange(before: string, after: string): TypedChange {
	const old = [...before];
	const next = [...after];
	let same = 0;
	while (same < old.length && same < next.length && old[same] === next[same]) same++;
	return { deleted: old.length - same, inserted: next.slice(same).join("").replace(/\r?\n/g, "\r") };
}

/** The key row's sticky modifiers: they apply to the next key or single character typed. */
export type StickyModifiers = { readonly ctrl: boolean; readonly alt: boolean };

/**
 * The key press `text` stands for when typed with `modifiers` held: a single letter, digit or other character as its
 * key with Ctrl or Alt (Ctrl and "c" is Ctrl+C); none without a modifier or for more than one character (typed as text).
 */
export function stickyKey(text: string, modifiers: StickyModifiers): KeyInput | undefined {
	if (!modifiers.ctrl && !modifiers.alt) return undefined;
	const characters = [...text];
	if (characters.length !== 1) return undefined;
	const code = /^[a-z]$/i.test(text) ? `Key${text.toUpperCase()}` : /^\d$/.test(text) ? `Digit${text}` : "";
	return { code, key: text, ctrl: modifiers.ctrl, alt: modifiers.alt };
}
