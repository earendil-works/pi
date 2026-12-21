// One immutable encryption key per vault Thing in the macOS user's Keychain.

import { Buffer } from "node:buffer";
import { execFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import type { Context, ThingId } from "@earendil-works/pi-roam/v1";
import { MacKeychainKind } from "./keychain-kind.ts";
import { SECRET_KEY_BYTES, secretError, type VaultBackend } from "./vault-backends.ts";

const SERVICE = "works.earendil.pi.vault";
const LABEL = "Pi vault key";
const HEX = Buffer.from("0123456789abcdef");
// The exit statuses from Apple's `security` for errSecItemNotFound and errSecDuplicateItem.
const NOT_FOUND = 44;
const DUPLICATE = 45;

/**
 * Adds to the user's default Keychain and reads from their search list (or uses the supplied Keychain for both).
 * The trusted application is Apple's security helper, not Pi. This is not isolation from other same-user processes.
 */
export function macKeychainBackend(keychain?: string): VaultBackend {
	return {
		kind: MacKeychainKind.name,
		migration: { label: "macOS Keychain" },
		provisionKey: async (vault, context) => {
			let stored = await readKey(vault, keychain, context);
			if (stored === undefined) {
				await addKey(vault, keychain, context);
				// Interactive `security` can exit successfully even if the command failed. Read the actual item;
				// it can also be the winner of a concurrent provision.
				stored = await readKey(vault, keychain, context);
				if (stored === undefined) throw secretError("vault-failed");
			}
			try {
				return fingerprint(stored);
			} finally {
				stored.fill(0);
			}
		},
		loadKey: async (vault, expected, context) => {
			const key = await readKey(vault, keychain, context);
			if (key === undefined) throw secretError("key-missing");
			if (fingerprint(key) === expected) return key;
			key.fill(0);
			throw secretError("key-missing");
		},
	};
}

async function addKey(vault: ThingId, keychain: string | undefined, context: Context): Promise<void> {
	// `security -i` receives the command over a pipe, not in the OS argument list. Without -U, it can't overwrite a key.
	const args = ["-s", SERVICE, "-a", vault, "-l", LABEL];
	const prefix = `add-generic-password ${args.map((arg) => JSON.stringify(arg)).join(" ")} -w `;
	const suffix = keychain === undefined ? "\n" : ` ${JSON.stringify(keychain)}\n`;
	const start = Buffer.byteLength(prefix);
	const end = start + SECRET_KEY_BYTES * 2;
	const input = Buffer.alloc(end + Buffer.byteLength(suffix));
	input.write(prefix);
	input.write(suffix, end);
	const generated = randomBytes(SECRET_KEY_BYTES);
	try {
		// Write the hex password directly into a buffer we can clear, not a JavaScript string.
		for (let i = 0; i < generated.length; i++) {
			const byte = generated[i]!;
			input[start + i * 2] = HEX[byte >> 4]!;
			input[start + i * 2 + 1] = HEX[byte & 15]!;
		}
		const { code, output } = await security(["-i"], context, input);
		output.fill(0);
		if (code !== 0 && code !== DUPLICATE) throw secretError("vault-failed");
	} finally {
		generated.fill(0);
		input.fill(0);
	}
}

async function readKey(vault: ThingId, keychain: string | undefined, context: Context): Promise<Buffer | undefined> {
	const args = ["find-generic-password", "-s", SERVICE, "-a", vault, "-w"];
	if (keychain !== undefined) args.push(keychain);
	const { code, output } = await security(args, context);
	try {
		if (code === NOT_FOUND) return undefined;
		if (code !== 0) throw secretError("vault-failed");
		// A different or corrupt item must not be silently decoded as a key or replaced.
		if (output.length !== SECRET_KEY_BYTES * 2 + 1 || output.at(-1) !== 10) throw secretError("vault-failed");
		const key = Buffer.alloc(SECRET_KEY_BYTES);
		for (let i = 0; i < key.length; i++) {
			const hi = HEX.indexOf(output[i * 2]!);
			const lo = HEX.indexOf(output[i * 2 + 1]!);
			if (hi === -1 || lo === -1) {
				key.fill(0);
				throw secretError("vault-failed");
			}
			key[i] = (hi << 4) | lo;
		}
		return key;
	} finally {
		output.fill(0);
	}
}

function fingerprint(key: Uint8Array): string {
	return createHash("sha256").update(key).digest("hex");
}

function security(args: string[], context: Context, input?: Buffer): Promise<{ code: number; output: Buffer }> {
	if (context.abortSignal?.aborted) throw secretError("vault-failed");
	return new Promise((resolve, reject) => {
		const child = execFile(
			"/usr/bin/security",
			args,
			{ encoding: "buffer", signal: context.abortSignal, timeout: 30_000, killSignal: "SIGKILL", maxBuffer: 1024 },
			(error, output, stderr) => {
				stderr.fill(0);
				const code = error === null ? 0 : error.code;
				if (typeof code === "number" && !context.abortSignal?.aborted) resolve({ code, output });
				else {
					output.fill(0);
					reject(secretError("vault-failed"));
				}
			},
		);
		// An access refusal or cancellation can close the pipe before the input is written.
		child.stdin?.on("error", () => {});
		child.stdin?.end(input);
	});
}
