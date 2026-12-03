// Seals a secret at rest and authenticates its association with one owner, token, vault, key and revision.

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { MAX_SECRET_VALUE_BYTES } from "./contract.server.ts";
import { secretVaultError } from "./vaults.ts";

/** AES-256 key length in bytes. */
export const SECRET_KEY_BYTES = 32;

/** Non-secret row metadata authenticated alongside the ciphertext. */
export type SecretBinding = {
	readonly token: string;
	readonly owner: string;
	readonly vault: string;
	readonly keyReference: string;
	readonly revision: string;
};

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_CIPHERTEXT_LENGTH = 4 * Math.ceil(MAX_SECRET_VALUE_BYTES / 3);

/** Encrypts with a fresh nonce on every write. The caller owns and clears the key. */
export function sealValue(value: Uint8Array, key: Uint8Array, binding: SecretBinding) {
	const nonce = randomBytes(NONCE_BYTES);
	const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
	cipher.setAAD(bindingBytes(binding));
	const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
	return {
		nonce: nonce.toString("base64"),
		ciphertext: ciphertext.toString("base64"),
		tag: cipher.getAuthTag().toString("base64"),
	};
}

/** Releases plaintext only after authentication and clears provisional plaintext even on failure. */
export function openValue(row: SecretBinding & ReturnType<typeof sealValue>, key: Uint8Array): Uint8Array {
	// Rows restored from disk may be corrupt. Bound the encoded value before allocating a decode buffer.
	if (row.nonce.length !== 16 || row.tag.length !== 24 || row.ciphertext.length > MAX_CIPHERTEXT_LENGTH) {
		throw secretVaultError("access_denied");
	}
	const nonce = Buffer.from(row.nonce, "base64");
	const tag = Buffer.from(row.tag, "base64");
	const ciphertext = Buffer.from(row.ciphertext, "base64");
	if (
		nonce.byteLength !== NONCE_BYTES ||
		tag.byteLength !== TAG_BYTES ||
		ciphertext.byteLength > MAX_SECRET_VALUE_BYTES
	) {
		throw secretVaultError("access_denied");
	}
	let head: Buffer | undefined;
	let tail: Buffer | undefined;
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
		decipher.setAAD(bindingBytes(row));
		decipher.setAuthTag(tag);
		head = decipher.update(ciphertext);
		tail = decipher.final();
		return Buffer.concat([head, tail]);
	} catch {
		throw secretVaultError("access_denied");
	} finally {
		head?.fill(0);
		tail?.fill(0);
	}
}

/** This tuple is part of the at-rest format; keep its order and encoding stable. */
function bindingBytes({ token, owner, vault, keyReference, revision }: SecretBinding): Buffer {
	return Buffer.from(JSON.stringify(["p3.secrets.v1", token, owner, vault, keyReference, revision]), "utf8");
}
