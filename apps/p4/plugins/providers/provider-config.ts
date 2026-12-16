// A provider's configuration as pi's entry and as the store keeps an app-made one (pure): the entry made from the
// stored pieces (the key and the provider's headers left out: they have rows of their own), the pieces made from an
// entry, the setters' changes of one piece, a model's configured headers, and the route a configuration gives its
// requests (`Route`), compared field by field. A stored credential is used only on the route it was signed in for.

import type { Api, Provider } from "@earendil-works/p4/v1";
import { type ConnectionPatch, NO_CONFIG, type ProviderId } from "./contract.ts";
import type { FileProviderValue } from "./models-file-schema.ts";
import type { Route, StoredConfig, StoredHeader } from "./own.server.ts";

/** A JSON record, as configuration pieces are. */
type Json = Readonly<Record<string, unknown>>;

/** The route no configuration overrides: the provider's own. */
export const DEFAULT_ROUTE: Route = { models: [] };

/** Model provider `provider`'s configuration before anything was set (`NO_CONFIG`). */
export function emptyConfig(provider: ProviderId): StoredConfig {
	return { provider, connection: {}, headers: [], models: [], overrides: {}, revision: NO_CONFIG };
}

/** `config` as pi's provider entry, without the key and the provider's headers. */
export function entryOf(config: StoredConfig): Json {
	return {
		...config.connection,
		...(config.models.length > 0 ? { models: config.models } : {}),
		...(Object.keys(config.overrides).length > 0 ? { modelOverrides: config.overrides } : {}),
	};
}

/** Pi's entry `entry` (checked: no key, no `oauth`, no provider headers) as the stored pieces of `config`. */
export function piecesOf(config: StoredConfig, entry: Json): StoredConfig {
	const { models, modelOverrides, ...connection } = entry;
	return {
		...config,
		connection,
		// Checked against pi's entry by `checkConfig` before it is stored.
		models: (models ?? []) as StoredConfig["models"],
		overrides: (modelOverrides ?? {}) as StoredConfig["overrides"],
	};
}

/** `connection` with `patch`'s fields: each given one set, a `null` one cleared. */
export function patchedConnection(connection: Json, patch: ConnectionPatch): Json {
	const next: Record<string, unknown> = { ...connection };
	for (const [field, value] of Object.entries(patch)) {
		if (value === undefined) continue;
		if (value === null) delete next[field];
		else next[field] = value;
	}
	return next;
}

/**
 * `headers` with header `name` set to `header` (in the place of one of the same name in any case, else added last), or
 * removed (`null`): header names are case-insensitive.
 */
export function withHeader(
	headers: readonly StoredHeader[],
	name: string,
	header: StoredHeader | null,
): StoredHeader[] {
	const lower = name.toLowerCase();
	const at = headers.findIndex((one) => one.name.toLowerCase() === lower);
	if (header === null) return headers.filter((_one, index) => index !== at);
	if (at < 0) return [...headers, header];
	return headers.map((one, index) => (index === at ? header : one));
}

/** `models` with custom model `model` set to `definition` (in its place, else added last), or removed (`null`). */
export function withModel(models: readonly Json[], model: string, definition: Json | null): Json[] {
	const at = models.findIndex((one) => one.id === model);
	if (definition === null) return models.filter((_one, index) => index !== at);
	if (at < 0) return [...models, definition];
	return models.map((one, index) => (index === at ? definition : one));
}

/** `overrides` with model `model`'s override changed by `patch` (a `null` field removed; none left: no override). */
export function withOverride(
	overrides: Readonly<Record<string, Json>>,
	model: string,
	patch: Json,
): Record<string, Json> {
	const next: Record<string, unknown> = { ...(Object.hasOwn(overrides, model) ? overrides[model] : {}) };
	for (const [field, value] of Object.entries(patch)) {
		if (value === null) delete next[field];
		else next[field] = value;
	}
	const { [model]: _old, ...others } = overrides;
	return Object.keys(next).length === 0 ? others : { ...others, [model]: next };
}

/** The route of configuration `entry` (pi's entry, checked): its own `baseUrl` and `api`, and each model's. */
export function routeOf(entry: Pick<FileProviderValue, "baseUrl" | "api" | "models">): Route {
	const models: Route["models"][number][] = [];
	for (const model of entry.models ?? []) {
		if (model.baseUrl === undefined && model.api === undefined) continue;
		models.push({
			model: model.id as Route["models"][number]["model"],
			...(model.baseUrl === undefined ? {} : { baseUrl: model.baseUrl }),
			...(model.api === undefined ? {} : { api: model.api }),
		});
	}
	return {
		...(entry.baseUrl === undefined ? {} : { baseUrl: entry.baseUrl }),
		...(entry.api === undefined ? {} : { api: entry.api }),
		models,
	};
}

/** The route of app-made configuration `config`. */
export function configRoute(config: StoredConfig): Route {
	// Checked against pi's entry (`checkConfig`) before it was stored.
	return routeOf(entryOf(config) as Pick<FileProviderValue, "baseUrl" | "api" | "models">);
}

/** Whether routes `a` and `b` (absent: the default route) send requests to the same places, models in any order. */
export function sameRoute(a: Route | undefined, b: Route | undefined): boolean {
	const one = a ?? DEFAULT_ROUTE;
	const other = b ?? DEFAULT_ROUTE;
	if (one.baseUrl !== other.baseUrl || one.api !== other.api || one.models.length !== other.models.length)
		return false;
	const byModel = new Map(other.models.map((model) => [model.model, model]));
	return one.models.every((model) => {
		const found = byModel.get(model.model);
		return found !== undefined && found.baseUrl === model.baseUrl && found.api === model.api;
	});
}

/**
 * Model `model`'s configured headers in `config` (pi's `rawModelHeaders`): its override's, then its custom definition's
 * over them; `undefined` for none. Plain values by rule (`checkConfig`).
 */
export function modelHeaders(config: StoredConfig, model: string): Record<string, string> | undefined {
	const override = Object.hasOwn(config.overrides, model) ? config.overrides[model]?.headers : undefined;
	const definition = config.models.find((one) => one.id === model)?.headers;
	if (override === undefined && definition === undefined) return undefined;
	// Checked against pi's entry (`FileOverride`, `FileModel`: `map(str())`) before they were stored.
	return {
		...(override as Record<string, string> | undefined),
		...(definition as Record<string, string> | undefined),
	};
}

/** Each loaded provider's APIs (`apisOf`). */
const APIS = new WeakMap<Provider, ReadonlySet<Api>>();

/** The chat APIs pi-ai's provider `pi` streams (those it says, and its models'), made once per loaded provider. */
export function apisOf(pi: Provider): ReadonlySet<Api> {
	let apis = APIS.get(pi);
	if (apis === undefined) {
		apis = new Set([...(pi.chatApis ?? []), ...pi.getModels().map((model) => model.api)]);
		APIS.set(pi, apis);
	}
	return apis;
}
