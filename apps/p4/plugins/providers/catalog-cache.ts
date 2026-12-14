// The saved pi.dev catalogs in the server's cache directory (`CatalogCache`, pi-ai's `ModelsStore`): one file per
// provider, `<cacheDir>/models/<providerType>.json`, holding pi-ai's `ModelsStoreEntry` as pi.dev's answer gave it.
// Written whole to a file beside it, then renamed over it, so a reader never sees half a file; the server is the only
// writer (one `ProviderCatalog` per provider). A file that can't be read or isn't an entry counts as missing, a model in
// it p4 can't use is left out (`catalog-models.ts`): the cache is what can be made again, by fetching.

import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ModelsStore, ModelsStoreEntry, ModelsStoreOperationOptions } from "@earendil-works/p4/v1/server";
import { uuidv7 } from "@earendil-works/p4/v1/server";
import { usableModels } from "./catalog-models.ts";

/** pi-ai's `ModelsStore` over the files in `folder` (see the file's head). */
export class CatalogCache implements ModelsStore {
	readonly #folder: string;

	constructor(folder: string) {
		this.#folder = folder;
	}

	async read(providerId: string, options?: ModelsStoreOperationOptions): Promise<ModelsStoreEntry | undefined> {
		let text: string;
		try {
			text = await readFile(this.#file(providerId), { encoding: "utf8", signal: options?.signal });
		} catch (error) {
			if (options?.signal?.aborted === true) throw error;
			return undefined;
		}
		return entryOf(text, providerId);
	}

	async write(providerId: string, entry: ModelsStoreEntry, options?: ModelsStoreOperationOptions): Promise<void> {
		options?.signal?.throwIfAborted();
		await mkdir(this.#folder, { recursive: true, mode: 0o700 });
		const next = join(this.#folder, `.${providerId}.${uuidv7()}.json`);
		try {
			await writeFile(next, JSON.stringify(entry), { mode: 0o600 });
			await rename(next, this.#file(providerId));
		} finally {
			await rm(next, { force: true });
		}
	}

	async delete(providerId: string): Promise<void> {
		await rm(this.#file(providerId), { force: true });
	}

	#file(providerId: string): string {
		return join(this.#folder, `${providerId}.json`);
	}
}

/**
 * A saved file's entry (a trust boundary: a file anyone may have changed), `undefined` when it holds none; its models
 * checked as pi.dev's answer is (`usableModels`).
 */
function entryOf(text: string, providerId: string): ModelsStoreEntry | undefined {
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null || !("models" in value) || !Array.isArray(value.models)) {
		return undefined;
	}
	const number = (field: unknown) => (typeof field === "number" ? field : undefined);
	const etag = "etag" in value && typeof value.etag === "string" ? value.etag : undefined;
	return {
		models: usableModels(value.models, `the saved catalog of ${providerId}`),
		lastModified: "lastModified" in value ? number(value.lastModified) : undefined,
		checkedAt: "checkedAt" in value ? number(value.checkedAt) : undefined,
		etag,
	};
}
