// pi.dev's model catalog of one pi-ai provider (`fetchPiDevCatalog`): the request (`/api/models/providers/<id>` at the
// server's catalog origin, `ServerRuntime.modelCatalogOrigin`; the model types this pi-ai reads as `?types=`, its
// version as `?pi-version=`, revalidated with the saved ETag), with a bounded retry, and what the answer was, as a
// tagged result: a new catalog (`catalog`, its usable models only: `catalog-models.ts`), the saved one confirmed (304,
// `unchanged`), none for this provider (404, 501: `absent`), an answer of no use (`failed`: an error status, a body
// that is no list, or a list none of whose models is usable; an empty list is a catalog with no models), or pi.dev not
// reached (`unreached`). Network trouble is a result, never thrown; only an abort throws.
// The entries of `catalog`, `unchanged` and `absent` are what the cache saves (`ModelsStoreEntry`, pi-ai's). pi.dev
// serves the newest catalog published for a minimum version at or below `pi-version` (the repository's
// `scripts/model-catalog-protocol.ts`): the same protocol as the coding agent's
// (`packages/coding-agent/src/core/remote-catalog-provider.ts`).

import { type AnyModel, formatUserAgent, type ModelsStoreEntry, PI_AI_VERSION } from "@earendil-works/p4/v1/server";
import { CATALOG_MODEL_TYPES, usableModels } from "./catalog-models.ts";
import type { ProviderTypeId } from "./contract.ts";

/**
 * What a request came to: an entry to save (`catalog`, `unchanged`: the saved one checked again, `absent`: no models,
 * published now), or why there is none (`failed`, `unreached`: a fixed text naming no address).
 */
export type CatalogFetch =
	| { readonly kind: "catalog"; readonly entry: ModelsStoreEntry }
	| { readonly kind: "unchanged"; readonly entry: ModelsStoreEntry }
	| { readonly kind: "absent"; readonly entry: ModelsStoreEntry }
	| { readonly kind: "failed"; readonly reason: string }
	| { readonly kind: "unreached"; readonly reason: string };

/**
 * Fetches provider `providerType`'s catalog from `origin`, revalidating `saved` (the entry saved last, if any);
 * `signal` ends it (the only throw).
 */
export async function fetchPiDevCatalog(
	origin: string,
	providerType: ProviderTypeId,
	saved: ModelsStoreEntry | undefined,
	signal: AbortSignal,
): Promise<CatalogFetch> {
	// Only a saved body backs the validator, so a 304 never leaves the catalog empty.
	const validator = saved !== undefined && saved.models.length > 0 ? saved.etag : undefined;
	let response: Response;
	try {
		response = await requestWithRetry(catalogUrl(origin, providerType), validator, signal);
	} catch (error) {
		if (signal.aborted) throw error;
		// Its name only: a fetch's message may hold the address.
		return { kind: "unreached", reason: `pi.dev not reached (${error instanceof Error ? error.name : "an error"})` };
	}
	const checkedAt = Date.now();
	if (response.status === 304 && saved !== undefined) return { kind: "unchanged", entry: { ...saved, checkedAt } };
	if (response.status === 404 || response.status === 501) {
		// No catalog for this provider, as of now: the models go, and the shown time moves (pi.dev answered).
		return { kind: "absent", entry: { models: [], lastModified: checkedAt, checkedAt } };
	}
	if (!response.ok) {
		await response.body?.cancel();
		return { kind: "failed", reason: `pi.dev answered ${response.status}` };
	}
	let body: unknown;
	try {
		body = await response.json();
	} catch (error) {
		if (signal.aborted) throw error;
		return { kind: "failed", reason: "pi.dev's answer is no JSON" };
	}
	const models = catalogModels(providerType, body);
	if (models === undefined) return { kind: "failed", reason: "pi.dev's answer holds no usable model" };
	const lastModified = Date.parse(response.headers.get("last-modified") ?? "");
	return {
		kind: "catalog",
		entry: {
			models,
			lastModified: Number.isNaN(lastModified) ? 0 : lastModified,
			etag: response.headers.get("etag") ?? undefined,
			checkedAt,
		},
	};
}

/** The request's address: `origin`, the provider's path, the types and pi-ai's version. */
function catalogUrl(origin: string, providerType: ProviderTypeId): URL {
	const url = new URL(`/api/models/providers/${encodeURIComponent(providerType)}`, origin);
	url.searchParams.set("types", CATALOG_MODEL_TYPES.join(","));
	url.searchParams.set("pi-version", PI_AI_VERSION);
	return url;
}

/** One attempt's time; a hung connection is tried again. */
const ATTEMPT_MS = 4_000;

/** Attempts after the first, for a network failure or a status worth trying again. */
const RETRIES = 2;

const RETRIED_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);

/** The request, tried again after a network failure or a status worth it; `signal` ends every attempt. */
async function requestWithRetry(url: URL, validator: string | undefined, signal: AbortSignal): Promise<Response> {
	const headers: Record<string, string> = { accept: "application/json", "user-agent": formatUserAgent() };
	if (validator !== undefined) headers["if-none-match"] = validator;
	for (let attempt = 0; ; attempt++) {
		signal.throwIfAborted();
		try {
			const response = await fetch(url, {
				headers,
				signal: AbortSignal.any([signal, AbortSignal.timeout(ATTEMPT_MS)]),
			});
			if (!RETRIED_STATUSES.has(response.status) || attempt >= RETRIES) return response;
			await response.body?.cancel();
		} catch (error) {
			if (signal.aborted || attempt >= RETRIES) throw error;
		}
	}
}

/**
 * The usable models of a catalog's body (a trust boundary: pi.dev's answer): an array, `{ models }` or an object by id,
 * each named as `providerType`'s; none for an empty list (a catalog with no models). `undefined` when the body is no
 * list, or none of its models is usable: an answer of no use.
 */
export function catalogModels(providerType: ProviderTypeId, body: unknown): AnyModel[] | undefined {
	const entries = Array.isArray(body)
		? body
		: typeof body === "object" && body !== null && "models" in body && Array.isArray(body.models)
			? body.models
			: typeof body === "object" && body !== null
				? Object.values(body)
				: undefined;
	if (entries === undefined) return undefined;
	const models = usableModels(entries, `pi.dev's catalog of ${providerType}`);
	if (entries.length > 0 && models.length === 0) return undefined;
	return models.map((model) => ({ ...model, provider: providerType }));
}
