// A provider's configuration as pi's entry and as the store keeps an app-made one (pure): the entry made from the
// stored pieces (the key and the provider's headers left out: they have rows of their own), the pieces made from an
// entry, the setters' changes of one piece, a model's configured headers, and the route a configuration gives its
// requests (`Route`), compared field by field. A stored credential is used only on the route it was signed in for.

import type { Api, Provider } from "@earendil-works/p4/v1";
import { type ConfigRevision, type ConnectionPatch, NO_CONFIG, type ProviderId } from "./contract.ts";
import type { FileProviderValue } from "./models-file-schema.ts";
import type { EffectiveSetup, KeyFrom, Route, StoredConfig, StoredHeader } from "./own.server.ts";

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

/**
 * A kept provider's file entry `entry` (pi's entry, checked) as the configuration a request reads, at revision
 * `revision`: its pieces, and its headers as values to resolve (a file's are parsed, as pi's: a literal stays itself).
 * Its key is apart (`entry.apiKey`), and `oauth` is never applied.
 */
export function fileConfig(provider: ProviderId, entry: Json, revision: ConfigRevision): StoredConfig {
	const { apiKey: _apiKey, oauth: _oauth, headers, ...rest } = entry;
	// Checked against pi's entry: headers by name, each a string.
	const named = Object.entries((headers ?? {}) as Record<string, string>);
	return {
		...piecesOf(emptyConfig(provider), rest),
		headers: named.map(([name, value]) => ({ name, kind: "config-value", value })),
		revision,
	};
}

/**
 * The configuration setup `setup` of model provider `provider` gives (an app-made one's row, a kept one's file entry);
 * `undefined`: none (no configuration, or a kept entry not in force).
 */
export function setupConfig(provider: ProviderId, setup: EffectiveSetup): StoredConfig | undefined {
	switch (setup.kind) {
		case "app":
			return setup.config;
		case "file":
			return fileConfig(provider, setup.entry, setup.revision);
		case "none":
		case "pending":
			return undefined;
	}
}

/** Setup `setup`'s configuration revision (`NO_CONFIG`: none, or a kept entry not in force). */
export function setupRevision(setup: EffectiveSetup): ConfigRevision {
	return setup.kind === "app" || setup.kind === "file" ? setup.revision : NO_CONFIG;
}

/** The key a kept provider's entry declares in setup `setup` (its text, a literal or a key value); `undefined`: none. */
export function fileKeyOf(setup: EffectiveSetup): string | undefined {
	// Checked against pi's entry: a key is a string.
	return setup.kind === "file" ? (setup.entry.apiKey as string | undefined) : undefined;
}

/**
 * Which key a provider's requests use, as its own catalog is bound to it: where it comes from (`from`: the row's
 * `keyFrom`, or `file` when a kept entry declares one), the stored credential's secret `token`, and the configuration
 * `revision` an owner's key value or a file's key came with (never the key's text: a file's may be a literal); `""`:
 * none. A new key source drops the shown list and fetches again.
 */
export function keySourceOf(from: KeyFrom | "file", token: string, revision: ConfigRevision): string {
	switch (from) {
		case "file":
			return `file:${revision}`;
		case "secret":
			return token;
		case "config-value":
			return `value:${revision}`;
		case "none":
			return "";
	}
}

/** The route setup `setup` gives requests (the default route: none, or a kept entry not in force). */
export function setupRoute(setup: EffectiveSetup): Route {
	return setup.kind === "app" || setup.kind === "file" ? setup.route : DEFAULT_ROUTE;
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

/** Whether two JSON values are the same, field by field (never serialized): object keys in any order. */
export function sameJson(a: unknown, b: unknown): boolean {
	if (a === b) return true;
	if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
	if (Array.isArray(a))
		return Array.isArray(b) && a.length === b.length && a.every((item, at) => sameJson(item, b[at]));
	if (Array.isArray(b)) return false;
	const one = a as Record<string, unknown>;
	const other = b as Record<string, unknown>;
	const keys = Object.keys(one);
	return (
		keys.length === Object.keys(other).length &&
		keys.every((key) => Object.hasOwn(other, key) && sameJson(one[key], other[key]))
	);
}
