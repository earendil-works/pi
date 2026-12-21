// Authenticated Secrets rows: ciphertext is bound to its token, thing and vault.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import { MAX_SECRET_VALUE_BYTES } from "./contract.server.ts";
import { secretsPlugin } from "./plugin.ts";
import {
	SECRET_KEY_BYTES,
	sanitizeVaultError,
	secretError,
	type VaultBackend,
	type VaultBackendLookup,
} from "./vault-backends.ts";
import type { RegisteredVault } from "./vault-selection.ts";

/** The row identity and vault authenticated with every value. */
export type ValueBinding = {
	readonly token: string;
	readonly thing: ThingId;
	readonly vault: ThingId;
};

type BoundValue = Pick<ValueBinding, "token" | "thing">;

/** Encrypts without passing value bytes to the key custodian. */
export function encryptForVault(
	backends: VaultBackendLookup,
	binding: BoundValue,
	vault: RegisteredVault,
	value: Uint8Array,
	context: Context,
) {
	const row = { ...binding, vault: vault.vault };
	return withVaultKey(backends.forKey(vault.vault, context), vault, context, (key) => ({
		...row,
		...encrypt(row, value, key),
	}));
}

/** Provisions an unregistered vault and verifies its independently loaded key before publishing the fingerprint. */
export async function provisionVault(
	backend: VaultBackend,
	vault: ThingId,
	context: Context,
): Promise<RegisteredVault> {
	try {
		const fingerprint = await backend.provisionKey(vault, context);
		const registered = { vault, fingerprint };
		await withVaultKey(backend, registered, context, () => {});
		return registered;
	} catch (error) {
		throw keyFailure(error);
	}
}

/** Uses the vault's registered key for both reads and writes, then clears the owned copy. */
export async function withVaultKey<T>(
	backend: VaultBackend | Promise<VaultBackend>,
	vault: RegisteredVault,
	context: Context,
	use: (key: Uint8Array) => T,
): Promise<T> {
	let key: Uint8Array | undefined;
	try {
		try {
			key = await (await backend).loadKey(vault.vault, vault.fingerprint, context);
		} catch (error) {
			throw keyFailure(error);
		}
		if (key.byteLength !== SECRET_KEY_BYTES) throw secretError("vault-failed");
		if (createHash("sha256").update(key).digest("hex") !== vault.fingerprint) throw secretError("key-missing");
		context.abortSignal?.throwIfAborted();
		return use(key);
	} catch (error) {
		throw sanitizeVaultError(error);
	} finally {
		if (key !== undefined) Uint8Array.prototype.fill.call(key, 0);
	}
}

// A backend can fail to read its key, not the encrypted value. Only decryption can declare that value unreadable.
function keyFailure(error: unknown) {
	const safe = sanitizeVaultError(error);
	return safe.code === secretsPlugin.id("item-unreadable") ? secretError("vault-failed") : safe;
}

const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const MAX_ENCODED_VALUE = 4 * Math.ceil(MAX_SECRET_VALUE_BYTES / 3);
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/][AQgw]==|[A-Za-z0-9+/]{2}[AEIMQUYcgkosw048]=)?$/;

/** Encrypts with a fresh nonce. The caller clears the value and key buffers. */
export function encrypt(binding: ValueBinding, value: Uint8Array, key: Uint8Array) {
	return encryptBound(associatedData(binding), value, key);
}

/** Decrypts an authenticated persisted row, clearing provisional plaintext bytes on every path. */
export function decrypt(row: ValueBinding & Encrypted, key: Uint8Array): Uint8Array {
	return decryptBound(associatedData(row), row, key);
}

/** A value sealed for vault `vault` outside the table (`Secrets.seal`): the vault's key opens it wherever it is kept. */
export type SealedValue = { readonly vault: ThingId } & Encrypted;

/** Seals `value` for `vault` with its key. The caller clears the value and key buffers. */
export function seal(vault: ThingId, value: Uint8Array, key: Uint8Array): SealedValue {
	return { vault, ...encryptBound(sealedData(vault), value, key) };
}

/** Opens a value sealed for its vault with that vault's key, clearing provisional plaintext bytes on every path. */
export function unseal(sealed: SealedValue, key: Uint8Array): Uint8Array {
	return decryptBound(sealedData(sealed.vault), sealed, key);
}

/** The nonce, ciphertext and tag of one encrypted value, base64. */
type Encrypted = { readonly nonce: string; readonly ciphertext: string; readonly tag: string };

function encryptBound(data: Buffer, value: Uint8Array, key: Uint8Array): Encrypted {
	const nonce = randomBytes(NONCE_BYTES);
	const cipher = createCipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
	cipher.setAAD(data);
	const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
	return {
		nonce: nonce.toString("base64"),
		ciphertext: ciphertext.toString("base64"),
		tag: cipher.getAuthTag().toString("base64"),
	};
}

function decryptBound(data: Buffer, row: Encrypted, key: Uint8Array): Uint8Array {
	// SQLite, restored data or a sealed file may be corrupt. Reject non-canonical encodings and bound decode allocations.
	if (
		row.nonce.length !== 16 ||
		row.tag.length !== 24 ||
		row.ciphertext.length > MAX_ENCODED_VALUE ||
		row.ciphertext.length % 4 !== 0 ||
		!BASE64.test(row.nonce) ||
		!BASE64.test(row.tag) ||
		!BASE64.test(row.ciphertext)
	) {
		throw secretError("item-unreadable");
	}
	const nonce = Buffer.from(row.nonce, "base64");
	const tag = Buffer.from(row.tag, "base64");
	const ciphertext = Buffer.from(row.ciphertext, "base64");
	if (
		nonce.byteLength !== NONCE_BYTES ||
		tag.byteLength !== TAG_BYTES ||
		ciphertext.byteLength > MAX_SECRET_VALUE_BYTES
	) {
		throw secretError("item-unreadable");
	}
	let plaintext: Buffer | undefined;
	let tail: Buffer | undefined;
	try {
		const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
		decipher.setAAD(data);
		decipher.setAuthTag(tag);
		plaintext = decipher.update(ciphertext);
		tail = decipher.final();
		return Buffer.concat([plaintext, tail]);
	} catch {
		throw secretError("item-unreadable");
	} finally {
		plaintext?.fill(0);
		tail?.fill(0);
	}
}

/** The order and UTF-8 JSON encoding of this tuple are part of the sealed format, distinct from a row's. */
function sealedData(vault: ThingId): Buffer {
	return Buffer.from(JSON.stringify(["pi.secrets.sealed.v1", vault]), "utf8");
}

/** The order and UTF-8 JSON encoding of this tuple are part of the at-rest format. */
function associatedData({ token, thing, vault }: ValueBinding): Buffer {
	return Buffer.from(JSON.stringify(["pi.secrets.v1", token, thing, vault]), "utf8");
}
