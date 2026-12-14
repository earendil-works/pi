// The recovery key: a file vault's 32 key bytes as text the owner can keep on paper and type back after a restore onto
// another machine: Crockford base32 (digits and capitals without I, L, O and U, so nothing reads as another
// character), in groups of four joined by `-` for reading (`7K2M-Q9XD-…`). Never the key file itself, whose header is
// the file vault's own.

import { SECRET_KEY_BYTES } from "./vault-backends.ts";

/** Crockford's base32 alphabet: a character's value is its index. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** Bits per character. */
const BITS = 5;

/** The key's characters: 52 for 32 bytes, the last one's low 4 bits zero. */
const KEY_TEXT = Math.ceil((SECRET_KEY_BYTES * 8) / BITS);

/** The text's groups: four characters each, the last one what is left. */
const GROUPS = /.{1,4}/g;

/** Key `key` as the owner reads it: Crockford base32 in groups of four. */
export function recoveryKeyText(key: Uint8Array): string {
	let text = "";
	let buffer = 0;
	let bits = 0;
	for (const byte of key) {
		buffer = ((buffer << 8) | byte) & 0xfff;
		bits += 8;
		while (bits >= BITS) {
			bits -= BITS;
			text += ALPHABET[(buffer >> bits) & 31];
		}
	}
	if (bits > 0) text += ALPHABET[(buffer << (BITS - bits)) & 31];
	return text.match(GROUPS)?.join("-") ?? "";
}

/** What a typed character means: lower case as upper case, and the look-alikes Crockford reads (I and L as 1, O as 0). */
const READ_AS: Readonly<Record<string, string>> = { I: "1", L: "1", O: "0" };

/**
 * The key bytes of recovery key `text` as the owner typed or pasted it (the groups' `-`, spaces and line breaks
 * ignored wherever they are, any case); `undefined` when it is no key's text.
 */
export function recoveryKeyBytes(text: string): Uint8Array | undefined {
	const typed = text.replace(/[\s-]+/g, "").toUpperCase();
	if (typed.length !== KEY_TEXT) return undefined;
	// Every character checked before any key byte is decoded: a refused text leaves no partial key behind.
	const values = [...typed].map((character) => ALPHABET.indexOf(READ_AS[character] ?? character));
	if (values.some((value) => value < 0)) return undefined;
	// Only the text `recoveryKeyText` writes: a last character with its unused bits set is a typo, not the key.
	const unused = KEY_TEXT * BITS - SECRET_KEY_BYTES * 8;
	if ((values[KEY_TEXT - 1]! & ((1 << unused) - 1)) !== 0) {
		values.fill(0);
		return undefined;
	}
	const bytes = new Uint8Array(SECRET_KEY_BYTES);
	let buffer = 0;
	let bits = 0;
	let at = 0;
	for (const value of values) {
		buffer = ((buffer << BITS) | value) & 0x1fff;
		bits += BITS;
		if (bits >= 8) {
			bits -= 8;
			bytes[at++] = (buffer >> bits) & 0xff;
		}
	}
	values.fill(0);
	return bytes;
}
