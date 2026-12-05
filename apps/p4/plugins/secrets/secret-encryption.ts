// Authenticated Secrets rows: ciphertext is bound to its token hash, row, thing, vault, key version and revision.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import type { ThingId } from "@earendil-works/p4/v1";
import { MAX_SECRET_VALUE_BYTES } from "./contract.server.ts";
import { secretError } from "./vault-backends.ts";

/** The row identity and key version authenticated with every value. */
export type ValueBinding = {
	readonly tokenHash: string;
	readonly reference: string;
	readonly thing: ThingId;
	readonly vault: ThingId;
	readonly keyReference: string;
	readonly revision: string;
};

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_ENCODED_VALUE = 4 * Math.ceil(MAX_SECRET_VALUE_BYTES / 3);
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?$/;

/** Encrypts with a fresh nonce. The caller clears the value and key buffers. */
export function encrypt(binding: ValueBinding, value: Uint8Array, key: Uint8Array) {
	const nonce = randomBytes(NONCE_BYTES);
	const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
	cipher.setAAD(associatedData(binding));
	const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
	return {
		nonce: nonce.toString("base64"),
		ciphertext: ciphertext.toString("base64"),
		tag: cipher.getAuthTag().toString("base64"),
	};
}

/** Decrypts an authenticated persisted row, clearing provisional plaintext bytes on every path. */
export function decrypt(row: ValueBinding & ReturnType<typeof encrypt>, key: Uint8Array): Uint8Array {
	// SQLite or restored data may be corrupt. Reject non-canonical encodings and bound decode allocations.
	if (
		row.nonce.length !== 16 ||
		row.tag.length !== 24 ||
		row.ciphertext.length > MAX_ENCODED_VALUE ||
		row.ciphertext.length % 4 !== 0 ||
		!BASE64.test(row.nonce) ||
		!BASE64.test(row.tag) ||
		!BASE64.test(row.ciphertext)
	) {
		throw secretError("access_denied");
	}
	const nonce = Buffer.from(row.nonce, "base64");
	const tag = Buffer.from(row.tag, "base64");
	const ciphertext = Buffer.from(row.ciphertext, "base64");
	if (
		nonce.byteLength !== NONCE_BYTES ||
		tag.byteLength !== TAG_BYTES ||
		ciphertext.byteLength > MAX_SECRET_VALUE_BYTES
	) {
		throw secretError("access_denied");
	}
	let plaintext: Buffer | undefined;
	let tail: Buffer | undefined;
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
		decipher.setAAD(associatedData(row));
		decipher.setAuthTag(tag);
		plaintext = decipher.update(ciphertext);
		tail = decipher.final();
		return Buffer.concat([plaintext, tail]);
	} catch {
		throw secretError("access_denied");
	} finally {
		plaintext?.fill(0);
		tail?.fill(0);
	}
}

/** The order and UTF-8 JSON encoding of this tuple are part of the at-rest format. */
function associatedData({ tokenHash, reference, thing, vault, keyReference, revision }: ValueBinding): Buffer {
	return Buffer.from(
		JSON.stringify(["p4.secrets.v2", tokenHash, reference, thing, vault, keyReference, revision]),
		"utf8",
	);
}
