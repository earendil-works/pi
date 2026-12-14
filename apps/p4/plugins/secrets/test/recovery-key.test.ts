// The recovery key's text (`recovery-key.ts`): a key's text reads back to the same bytes, grouped or not, spaces
// ignored; anything else is no key.

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { describe, it } from "node:test";
import { recoveryKeyBytes, recoveryKeyText } from "../recovery-key.ts";

describe("the recovery key's text", () => {
	it("round-trips a key, grouped by four, ungrouped, or with spaces", () => {
		for (let i = 0; i < 50; i++) {
			const key = randomBytes(32);
			const text = recoveryKeyText(key);
			assert.match(text, /^([A-Za-z0-9_-]{4}-){10}[A-Za-z0-9_-]{3}$/);
			assert.deepEqual(Buffer.from(recoveryKeyBytes(text) ?? []), key);
			const ungrouped = [...text].filter((_, at) => at % 5 !== 4).join("");
			assert.deepEqual(Buffer.from(recoveryKeyBytes(ungrouped) ?? []), key);
			assert.deepEqual(Buffer.from(recoveryKeyBytes(` ${text.slice(0, 20)}\n${text.slice(20)} `) ?? []), key);
		}
	});

	it("is no key for other text", () => {
		const text = recoveryKeyText(randomBytes(32));
		assert.equal(recoveryKeyBytes(""), undefined);
		assert.equal(recoveryKeyBytes(text.slice(1)), undefined, "a character short");
		assert.equal(recoveryKeyBytes(`${text.slice(0, 4)}+${text.slice(5)}`), undefined, "a separator moved");
		assert.equal(recoveryKeyBytes("!".repeat(43)), undefined);
	});
});
