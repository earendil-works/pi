// A model provider's setup as a request reads it, made once per setup (`setupIndex`): its configuration (an app-made
// one's row, a kept one's file entry, none), the route it gives, its revision, each model's configured headers by
// model id (its definition's, then its override's over them, as pi's `rawModelHeaders`, names compared
// case-insensitively), and whether a stored credential was signed in for its route, by token. `ProviderSetup` hands
// out the same setup object while the configuration is the same, so a request finds all of it with keyed reads, never
// re-reading the stored configuration, walking its models or comparing routes again.

import { mergeHeaders } from "@earendil-works/pi-roam/v1/server";
import type { ConfigRevision, ProviderId } from "./contract.ts";
import type { EffectiveSetup, Route, StoredConfig } from "./own.server.ts";
import { DEFAULT_ROUTE, emptyConfig, fileConfig, sameRoute, setupRevision } from "./provider-config.ts";

/** A setup as a request reads it (see the file's head). */
export type SetupIndex = {
	readonly config: StoredConfig;
	readonly route: Route;
	readonly revision: ConfigRevision;
	/** Each model's configured headers, by model id (a model with none is absent). */
	readonly modelHeaders: ReadonlyMap<string, Readonly<Record<string, string>>>;
	/** Whether a stored credential, by its secret's token, was signed in for `route`: compared once per token. */
	readonly signedHere: Map<string, boolean>;
};

/**
 * Whether the stored credential selected by `token`, signed in for `signedFor`, may go where `index`'s setup sends
 * requests: compared field by field once per token and setup (a token's `signedFor` is written with it, never alone).
 */
export function signedForHere(index: SetupIndex, token: string, signedFor: Route | undefined): boolean {
	let found = index.signedHere.get(token);
	if (found === undefined) {
		found = sameRoute(signedFor, index.route);
		index.signedHere.set(token, found);
	}
	return found;
}

/** Each setup's index, made at its first request and kept while the setup is. */
const INDEXES = new WeakMap<EffectiveSetup, SetupIndex>();

/** Model provider `provider`'s setup `setup` as a request reads it: one index per setup object. */
export function setupIndex(provider: ProviderId, setup: EffectiveSetup): SetupIndex {
	// `none` and `pending` setups are shared by every provider, and their index is a few constants: made each time.
	if (setup.kind === "none" || setup.kind === "pending") return indexOf(provider, setup);
	let made = INDEXES.get(setup);
	if (made === undefined) {
		made = indexOf(provider, setup);
		INDEXES.set(setup, made);
	}
	return made;
}

/** `setup`'s index, made now. */
function indexOf(provider: ProviderId, setup: EffectiveSetup): SetupIndex {
	switch (setup.kind) {
		case "app":
			return {
				config: setup.config,
				route: setup.route,
				revision: setup.revision,
				modelHeaders: headersOf(setup.config),
				signedHere: new Map(),
			};
		case "file": {
			const config = fileConfig(provider, setup.entry, setup.revision);
			return {
				config,
				route: setup.route,
				revision: setup.revision,
				modelHeaders: headersOf(config),
				signedHere: new Map(),
			};
		}
		case "none":
		case "pending": {
			const config = emptyConfig(provider);
			return {
				config,
				route: DEFAULT_ROUTE,
				revision: setupRevision(setup),
				modelHeaders: NO_HEADERS,
				signedHere: new Map(),
			};
		}
	}
}

/** No model's headers. Never changed. */
const NO_HEADERS: ReadonlyMap<string, Readonly<Record<string, string>>> = new Map();

/** Each model's configured headers in `config`: its custom definition's, then its override's over them. */
function headersOf(config: StoredConfig): ReadonlyMap<string, Readonly<Record<string, string>>> {
	const found = new Map<string, Record<string, string>>();
	// Checked against pi's entry (`FileModel`, `FileOverride`: headers `map(str())`) before they were stored.
	for (const model of config.models) {
		if (model.headers !== undefined) found.set(model.id as string, model.headers as Record<string, string>);
	}
	for (const [model, override] of Object.entries(config.overrides)) {
		if (override.headers === undefined) continue;
		const merged = mergeHeaders(found.get(model), override.headers as Record<string, string>);
		if (merged !== undefined) found.set(model, merged as Record<string, string>);
	}
	return found.size === 0 ? NO_HEADERS : found;
}
