// A provider's configuration as pi's entry and as the store keeps an app-made one (pure): the entry made from the
// stored pieces (the key and the provider's headers left out: they have rows of their own), the pieces made from an
// entry, the setters' changes of one piece, the setup's configuration and revision, and the route a configuration gives its
// requests (`Route`), compared field by field. A stored credential is used only on the route it was signed in for.

import { type ConfigRevision, type ConnectionPatch, NO_CONFIG, type ProviderId } from "./contract.ts";
import type { FileProviderValue } from "./models-file-schema.ts";
import type { EffectiveSetup, Route, StoredConfig, StoredHeader } from "./own.server.ts";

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

/**
 * The route of configuration `entry` (pi's entry, checked): its own `baseUrl` and `api`, and each model's where it
 * differs from them.
 */
export function routeOf(entry: Pick<FileProviderValue, "baseUrl" | "api" | "models">): Route {
	const models: Route["models"][number][] = [];
	for (const model of entry.models ?? []) {
		// A model's own address or API only where it differs from the provider's: one naming the same goes where it would.
		const baseUrl = model.baseUrl === entry.baseUrl ? undefined : model.baseUrl;
		const api = model.api === entry.api ? undefined : model.api;
		if (baseUrl === undefined && api === undefined) continue;
		models.push({
			model: model.id as Route["models"][number]["model"],
			...(baseUrl === undefined ? {} : { baseUrl }),
			...(api === undefined ? {} : { api }),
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

/**
 * Whether routes `a` and `b` (absent: the default route) send requests to the same places, models in any order. A
 * model's address or API equal to its route's own is no destination of its own, on either side (a route stored before
 * that rule, or carried by a restore, may still list one).
 */
export function sameRoute(a: Route | undefined, b: Route | undefined): boolean {
	const one = a ?? DEFAULT_ROUTE;
	const other = b ?? DEFAULT_ROUTE;
	if (one.baseUrl !== other.baseUrl || one.api !== other.api) return false;
	const own = ownModels(one);
	const theirs = ownModels(other);
	if (own.size !== theirs.size) return false;
	for (const [model, at] of own) {
		const found = theirs.get(model);
		if (found === undefined || found.baseUrl !== at.baseUrl || found.api !== at.api) return false;
	}
	return true;
}

/** `route`'s models with a destination of their own, by model: each field only where it differs from the route's. */
function ownModels(route: Route): ReadonlyMap<string, { readonly baseUrl?: string; readonly api?: string }> {
	const found = new Map<string, { readonly baseUrl?: string; readonly api?: string }>();
	for (const model of route.models) {
		const baseUrl = model.baseUrl === route.baseUrl ? undefined : model.baseUrl;
		const api = model.api === route.api ? undefined : model.api;
		if (baseUrl !== undefined || api !== undefined) found.set(model.model, { baseUrl, api });
	}
	return found;
}
