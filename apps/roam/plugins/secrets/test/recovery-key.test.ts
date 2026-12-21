// The recovery key's text (`recovery-key.ts`): Crockford base32 in groups of four; a key's text reads back to the same
// bytes, grouped or not, separators and spaces ignored wherever they are, in any case, look-alikes read as Crockford
// reads them; anything else is no key.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { recoveryKeyBytes, recoveryKeyText } from "../recovery-key.ts";

describe("the recovery key's text", () => {
	it("round-trips a key, grouped by four, ungrouped, with spaces, or in lower case", () => {
		for (let i = 0; i < 50; i++) {
			const key = randomBytes(32);
			const text = recoveryKeyText(key);
			assert.match(text, /^([0-9A-HJKMNP-TV-Z]{4}-){12}[0-9A-HJKMNP-TV-Z]{4}$/);
			assert.deepEqual(Buffer.from(recoveryKeyBytes(text) ?? []), key);
			assert.deepEqual(Buffer.from(recoveryKeyBytes(text.replaceAll("-", "")) ?? []), key);
			assert.deepEqual(Buffer.from(recoveryKeyBytes(` ${text.slice(0, 20)}\n${text.slice(20)} `) ?? []), key);
			assert.deepEqual(Buffer.from(recoveryKeyBytes(text.toLowerCase()) ?? []), key);
		}
	});

	it("ignores a separator wherever it is", () => {
		const key = randomBytes(32);
		const ungrouped = recoveryKeyText(key).replaceAll("-", "");
		const moved = `${ungrouped.slice(0, 3)}-${ungrouped.slice(3, 10)}--${ungrouped.slice(10)}`;
		assert.deepEqual(Buffer.from(recoveryKeyBytes(moved) ?? []), key);
	});

	it("reads I and L as 1, and O as 0", () => {
		const key = Buffer.alloc(32);
		key[1] = 0x40; // 00000 00001 0…: the text starts "01"
		const text = recoveryKeyText(key);
		assert.ok(text.startsWith("01"));
		assert.deepEqual(Buffer.from(recoveryKeyBytes(`OI${text.slice(2)}`) ?? []), key);
		assert.deepEqual(Buffer.from(recoveryKeyBytes(`ol${text.slice(2)}`) ?? []), key);
	});

	it("is no key for other text", () => {
		const text = recoveryKeyText(randomBytes(32));
		assert.equal(recoveryKeyBytes(""), undefined);
		assert.equal(recoveryKeyBytes(text.slice(1)), undefined, "a character short");
		assert.equal(recoveryKeyBytes(`${text}0`), undefined, "a character too many");
		assert.equal(recoveryKeyBytes(`${text.slice(0, 4)}+${text.slice(5)}`), undefined, "a character no key has");
		assert.equal(recoveryKeyBytes(`U${text.slice(1)}`), undefined, "U, which Crockford leaves out");
		const last = text.at(-1) === "1" ? "2" : "1";
		assert.equal(recoveryKeyBytes(`${text.slice(0, -1)}${last}`), undefined, "a last character with unused bits");
	});
});
