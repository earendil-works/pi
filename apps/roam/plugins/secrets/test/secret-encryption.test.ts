// Authenticated secret values: round trips, binding integrity, tamper refusal and bounded persisted input; sealed
// values (kept outside the table) the same, bound to their vault and never opened as a row or a row as one.

import assert from "node:assert/strict";
import { timingSafeEqual } from "node:crypto";
import { describe, it } from "node:test";
import { PluginError } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { MAX_SECRET_VALUE_BYTES } from "../contract.server.ts";
import { messages } from "../messages.ts";
import { secretsPlugin } from "../plugin.ts";
import { decrypt, encrypt, seal, unseal, type ValueBinding } from "../secret-encryption.ts";
import { SECRET_KEY_BYTES } from "../vault-backends.ts";

const BINDING: ValueBinding = {
	token: "token",
	thing: ids.thing("thing"),
	vault: ids.thing("vault"),
};

function testKey(): Uint8Array {
	return Uint8Array.from({ length: SECRET_KEY_BYTES }, (_, index) => index + 1);
}

function encrypted(binding: ValueBinding, value: Uint8Array, key: Uint8Array) {
	return { ...binding, ...encrypt(binding, value, key) };
}

function refused(read: () => unknown): void {
	assert.throws(read, (error: unknown) => {
		assert.ok(error instanceof PluginError);
		assert.equal(error.code, secretsPlugin.id("item-unreadable"));
		assert.equal(error.message, "Secret value is unreadable");
		assert.deepEqual(error.details, { message: messages.message("itemUnreadable") });
		return true;
	});
}

function alterBase64(encoded: string): string {
	const bytes = Buffer.from(encoded, "base64");
	try {
		bytes[0] = bytes[0]! ^ 1;
		return bytes.toString("base64");
	} finally {
		bytes.fill(0);
	}
}

describe("authenticated secret values", () => {
	it("round trips with a fresh nonce and preserves the maximum accepted value", () => {
		const key = testKey();
		const value = Uint8Array.from([1, 2, 3, 4]);
		const maximum = new Uint8Array(MAX_SECRET_VALUE_BYTES).fill(5);
		let opened: Uint8Array | undefined;
		let openedMaximum: Uint8Array | undefined;
		try {
			const first = encrypted(BINDING, value, key);
			const second = encrypted(BINDING, value, key);
			assert.notEqual(first.nonce, second.nonce, "two writes reused a nonce");
			assert.notEqual(first.tag, second.tag, "two writes produced the same authentication tag");

			opened = decrypt(first, key);
			assert.ok(timingSafeEqual(opened, value), "decrypted value changed");

			openedMaximum = decrypt(encrypted(BINDING, maximum, key), key);
			assert.ok(timingSafeEqual(openedMaximum, maximum), "maximum-sized value changed");
		} finally {
			key.fill(0);
			value.fill(0);
			maximum.fill(0);
			opened?.fill(0);
			openedMaximum?.fill(0);
		}
	});

	it("authenticates every binding field and refuses exchanged ciphertext", () => {
		const key = testKey();
		const firstValue = Uint8Array.from([1, 2, 3]);
		const secondValue = Uint8Array.from([4, 5, 6]);
		try {
			const first = encrypted(BINDING, firstValue, key);
			for (const changed of [
				{ ...first, token: "another-token" },
				{ ...first, thing: ids.thing("another-thing") },
				{ ...first, vault: ids.thing("another-vault") },
			]) {
				refused(() => decrypt(changed, key));
			}

			const secondBinding = {
				...BINDING,
				token: "second-token",
			};
			const second = encrypted(secondBinding, secondValue, key);
			refused(() => decrypt({ ...first, nonce: second.nonce, ciphertext: second.ciphertext, tag: second.tag }, key));
		} finally {
			key.fill(0);
			firstValue.fill(0);
			secondValue.fill(0);
		}
	});

	it("refuses changed encrypted components and the wrong key", () => {
		const key = testKey();
		const wrongKey = new Uint8Array(SECRET_KEY_BYTES).fill(9);
		const value = Uint8Array.from([1, 2, 3, 4]);
		try {
			const row = encrypted(BINDING, value, key);
			refused(() => decrypt({ ...row, nonce: alterBase64(row.nonce) }, key));
			refused(() => decrypt({ ...row, ciphertext: alterBase64(row.ciphertext) }, key));
			refused(() => decrypt({ ...row, tag: alterBase64(row.tag) }, key));
			refused(() => decrypt(row, wrongKey));
		} finally {
			key.fill(0);
			wrongKey.fill(0);
			value.fill(0);
		}
	});

	it("rejects malformed, non-canonical and oversized persisted encodings", () => {
		const key = testKey();
		const value = Uint8Array.from([1, 2, 3, 4]);
		const oversized = new Uint8Array(MAX_SECRET_VALUE_BYTES + 1).fill(5);
		try {
			const row = encrypted(BINDING, value, key);
			refused(() => decrypt({ ...row, nonce: "not-base64" }, key));
			refused(() => decrypt({ ...row, tag: `${"A".repeat(21)}B==` }, key));
			refused(() => decrypt({ ...row, ciphertext: "AAA" }, key));
			refused(() => decrypt({ ...row, ciphertext: "AAAA".repeat(Math.ceil(MAX_SECRET_VALUE_BYTES / 3) + 1) }, key));
			refused(() => decrypt(encrypted(BINDING, oversized, key), key));
		} finally {
			key.fill(0);
			value.fill(0);
			oversized.fill(0);
		}
	});
});

describe("sealed values", () => {
	it("round trip with a fresh nonce, bound to their vault", () => {
		const key = testKey();
		const value = Uint8Array.from([7, 8, 9]);
		let opened: Uint8Array | undefined;
		try {
			const first = seal(BINDING.vault, value, key);
			const second = seal(BINDING.vault, value, key);
			assert.notEqual(first.nonce, second.nonce, "two seals reused a nonce");
			opened = unseal(first, key);
			assert.ok(timingSafeEqual(opened, value), "unsealed value changed");
			refused(() => unseal({ ...first, vault: ids.thing("another-vault") }, key));
		} finally {
			key.fill(0);
			value.fill(0);
			opened?.fill(0);
		}
	});

	it("refuse changed components and the wrong key", () => {
		const key = testKey();
		const wrongKey = new Uint8Array(SECRET_KEY_BYTES).fill(9);
		const value = Uint8Array.from([1, 2, 3]);
		try {
			const sealed = seal(BINDING.vault, value, key);
			refused(() => unseal({ ...sealed, nonce: alterBase64(sealed.nonce) }, key));
			refused(() => unseal({ ...sealed, ciphertext: alterBase64(sealed.ciphertext) }, key));
			refused(() => unseal({ ...sealed, tag: alterBase64(sealed.tag) }, key));
			refused(() => unseal(sealed, wrongKey));
		} finally {
			key.fill(0);
			wrongKey.fill(0);
			value.fill(0);
		}
	});

	it("are no row, and a row is no sealed value", () => {
		const key = testKey();
		const value = Uint8Array.from([1, 2, 3]);
		try {
			const sealed = seal(BINDING.vault, value, key);
			refused(() => decrypt({ ...BINDING, ...sealed }, key));
			const row = encrypted(BINDING, value, key);
			refused(() => unseal({ vault: row.vault, nonce: row.nonce, ciphertext: row.ciphertext, tag: row.tag }, key));
		} finally {
			key.fill(0);
			value.fill(0);
		}
	});
});
