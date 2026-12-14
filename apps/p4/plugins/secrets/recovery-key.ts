// The recovery key: a file vault's 32 key bytes as text the owner can keep and paste back after a restore onto another
// machine (base64url, in groups of four joined by `-` for reading: `ABCD-EFGH-…`). Never the key file itself, whose
// header is the file vault's own.

import { SECRET_KEY_BYTES } from "./vault-backends.ts";

/** Characters per group. */
const GROUP = 4;

/** The key's base64url length, unpadded: 43 for 32 bytes. */
const KEY_TEXT = Math.ceil((SECRET_KEY_BYTES * 4) / 3);

/** The grouped text's length: the key's characters and one `-` between each two groups. */
const GROUPED_TEXT = KEY_TEXT + Math.ceil(KEY_TEXT / GROUP) - 1;

const BASE64URL = /^[A-Za-z0-9_-]+$/;

/** Key `key` as the owner reads it: base64url in groups of four. */
export function recoveryKeyText(key: Uint8Array): string {
	const bytes = Buffer.from(key);
	try {
		const text = bytes.toString("base64url");
		const groups: string[] = [];
		for (let at = 0; at < text.length; at += GROUP) groups.push(text.slice(at, at + GROUP));
		return groups.join("-");
	} finally {
		bytes.fill(0);
	}
}

/**
 * The key bytes of recovery key `text` as the owner pasted it (spaces and line breaks ignored, grouped or not);
 * `undefined` when it is no key's text. base64url has `-` in its alphabet, so the groups' `-` are told apart by place.
 */
export function recoveryKeyBytes(text: string): Uint8Array | undefined {
	const pasted = text.replace(/\s+/g, "");
	const key = pasted.length === GROUPED_TEXT ? ungrouped(pasted) : pasted;
	if (key === undefined || key.length !== KEY_TEXT || !BASE64URL.test(key)) return undefined;
	const bytes = Buffer.from(key, "base64url");
	// Only the text `recoveryKeyText` writes for these bytes: a changed last character decodes to the same bytes.
	if (bytes.length !== SECRET_KEY_BYTES || bytes.toString("base64url") !== key) {
		bytes.fill(0);
		return undefined;
	}
	return bytes;
}

/** Grouped text `text` without its separators; `undefined` when one is not where `recoveryKeyText` puts it. */
function ungrouped(text: string): string | undefined {
	let key = "";
	for (let at = 0; at < text.length; at += GROUP + 1) {
		const end = at + GROUP;
		if (end < text.length && text[end] !== "-") return undefined;
		key += text.slice(at, end);
	}
	return key;
}
