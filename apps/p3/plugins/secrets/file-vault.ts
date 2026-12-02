// The sealed file vault: ciphertext in Chord, with its AES key in a private file outside the Pi data directory.

import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { open, readFile, stat } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
	bytes,
	defineTable,
	type FacetHost,
	local,
	method,
	obj,
	type P3Principal,
	PluginError,
	type RegistryValue,
	str,
	untilAborted,
} from "@earendil-works/p3/v1";
import { type ServerRuntime, ServerRuntime as ServerRuntimeRegistry } from "@earendil-works/p3/v1/server";
import { FILE_VAULT, MAX_SECRET_VALUE_BYTES } from "./contract.server.ts";
import { type SecretVaultBackend, secretVaultError } from "./vaults.ts";

/** AES-256-GCM key and nonce sizes. */
const KEY_BYTES = 32;
const NONCE_BYTES = 12;

/** Sealed values contain no plaintext and follow the server store's ordinary backup path. */
const Values = defineTable("secrets.file-values", {
	version: 1,
	columns: {
		reference: str(),
		nonce: str(),
		ciphertext: str(),
		tag: str(),
	},
	key: ["reference"],
});

/** The private implementation behind the file vault's registry entry. */
const FileVaultStore = local("secrets.file-store", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ value: bytes({ max: MAX_SECRET_VALUE_BYTES }) }), str()),
		get: method(obj({ reference: str() }), bytes({ max: MAX_SECRET_VALUE_BYTES })),
		remove: method(obj({ reference: str() })),
	},
});

/** Serves sealed storage and clears its cached key when the object ends. */
export function serveFileVault(host: FacetHost<P3Principal>): void {
	host.serve(
		FileVaultStore,
		(_params, self) => {
			const values = self.table(Values);
			const runtime = self.registry(ServerRuntimeRegistry);
			let key: Uint8Array | undefined;
			let loading: Promise<Uint8Array> | undefined;
			const keyOf = async (): Promise<Uint8Array> => {
				loading ??= loadKey(runtime.value);
				key = await loading;
				return key;
			};
			self.onLive((context) => untilAborted(context).finally(() => key?.fill(0)));
			return {
				put: async ({ value }, context) => {
					const secretKey = await keyOf();
					const nonce = randomBytes(NONCE_BYTES);
					const cipher = createCipheriv("aes-256-gcm", secretKey, nonce);
					const ciphertext = Buffer.concat([cipher.update(value), cipher.final()]);
					const tag = cipher.getAuthTag();
					return self.tx(async (tx) => {
						for (let attempt = 0; attempt < 4; attempt++) {
							const reference = randomUUID();
							if ((await tx.get(values, { reference })) !== undefined) continue;
							tx.put(values, {
								reference,
								nonce: nonce.toString("base64"),
								ciphertext: ciphertext.toString("base64"),
								tag: tag.toString("base64"),
							});
							return reference;
						}
						throw secretVaultError("vault_failed");
					}, context);
				},
				get: async ({ reference }, context) => {
					const row = await self.tx((tx) => tx.get(values, { reference }), context);
					if (row === undefined) throw secretVaultError("item_missing");
					try {
						const nonce = Buffer.from(row.nonce, "base64");
						const tag = Buffer.from(row.tag, "base64");
						const ciphertext = Buffer.from(row.ciphertext, "base64");
						const decipher = createDecipheriv("aes-256-gcm", await keyOf(), nonce);
						decipher.setAuthTag(tag);
						return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
					} catch {
						throw secretVaultError("access_denied");
					}
				},
				remove: async ({ reference }, context) =>
					self.tx(async (tx) => {
						tx.delete(values, { reference });
						return null;
					}, context),
			};
		},
		{ untraced: true },
	);
}

/** The file vault backend contributed to `SecretVaultBackends`. */
export function fileVault(runtime: RegistryValue<ServerRuntime>): SecretVaultBackend {
	return {
		id: FILE_VAULT,
		maxValueBytes: MAX_SECRET_VALUE_BYTES,
		availability: () => "available",
		put: async (_owner, value, context) =>
			(await runtime.value.host.get(FileVaultStore, {}, context)).put({ value }, context),
		get: async (_owner, reference, context) =>
			(await runtime.value.host.get(FileVaultStore, {}, context)).get({ reference }, context),
		remove: async (_owner, reference, context) => {
			await (await runtime.value.host.get(FileVaultStore, {}, context)).remove({ reference }, context);
		},
	};
}

/** Loads this Pi's key, creating it outside the data directory with owner-only permissions when absent. */
async function loadKey(runtime: ServerRuntime): Promise<Uint8Array> {
	const path = keyPath(runtime.dataDir);
	try {
		const info = await stat(path);
		if ((info.mode & 0o077) !== 0) throw secretVaultError("access_denied");
		const key = await readFile(path);
		if (key.byteLength !== KEY_BYTES) {
			key.fill(0);
			throw secretVaultError("access_denied");
		}
		return key;
	} catch (error) {
		if (!isMissing(error)) throw sanitizeFileError(error);
	}
	const key = randomBytes(KEY_BYTES);
	try {
		const handle = await open(path, "wx", 0o600);
		try {
			await handle.writeFile(key);
			await handle.sync();
		} finally {
			await handle.close();
		}
		return key;
	} catch (error) {
		key.fill(0);
		if (!isExists(error)) throw sanitizeFileError(error);
		return loadKey(runtime);
	}
}

/** A key path beside, never inside, the directory normal backups copy. */
function keyPath(dataDir: string): string {
	return join(dirname(dataDir), `.${basename(dataDir)}.secrets-key`);
}

/** Whether a filesystem failure says the key does not exist. */
function isMissing(error: unknown): boolean {
	return error instanceof Error && "code" in error && error.code === "ENOENT";
}

/** Whether another process won key creation. */
function isExists(error: unknown): boolean {
	return error instanceof Error && "code" in error && error.code === "EEXIST";
}

/** Replaces filesystem details with one finite vault error. */
function sanitizeFileError(error: unknown): PluginError {
	if (error instanceof PluginError) return error;
	return secretVaultError("access_denied");
}
