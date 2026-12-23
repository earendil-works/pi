// The test runner's private files for the checkout's page base and host names. Each caller keys by Node version
// and all its build options, and decides what can be shared. A filesystem or codec failure always means a miss.

import { createHash, randomUUID } from "node:crypto";
import { readFile, rename, writeFile } from "node:fs/promises";
import { deserialize, serialize } from "node:v8";

/** A complete answer for this key from another job of the same run, or a miss. */
export async function readKept<T>(path: string, key: string): Promise<T | undefined> {
	try {
		const bytes = await readFile(path);
		const data = bytes.subarray(32);
		if (!createHash("sha256").update(key).update(data).digest().equals(bytes.subarray(0, 32))) return undefined;
		// Only jobs of this checkout on the same Node version write here.
		return deserialize(data) as T;
	} catch {
		return undefined;
	}
}

/** Concurrent first builders may each publish. Never expose a partial write to a reader. */
export async function keep(path: string, key: string, value: unknown): Promise<void> {
	try {
		// As in the base child's IPC: preserve maps, sets and byte arrays.
		const data = serialize(value);
		const checksum = createHash("sha256").update(key).update(data).digest();
		const temporary = `${path}.${randomUUID()}`;
		await writeFile(temporary, Buffer.concat([checksum, data]));
		await rename(temporary, path);
	} catch {
		// Nothing kept. The runner removes incomplete writes with its folder.
	}
}
