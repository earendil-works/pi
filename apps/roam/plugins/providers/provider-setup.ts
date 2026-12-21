// A model provider's configuration now, on the server (`ProviderSetup`), one value per provider for its account's
// composition, its kind's object and the checks a request is bound by.
//
// An app-made provider's is its store's `configs` row (`app`, with its revision and the route it gives), or none. A
// provider kept from models.json (the things layer's `keptOf`, read once: a thing is kept from its first commit and
// never unmarked) has its file entry alone, never an app row: `file` while the keeper's `settled` holds the thing (its
// entry still wins and was applied), read from the newest state at its declaration's layer, else `pending` (before the
// first pass, a refused, held or failed entry, a layer that can't be read). A kept entry's revision is new only when
// the entry or its layer changed (field by field, never a serialization), so an edit elsewhere in the file (a comment,
// another entry) changes nothing here and no worker fetches its definitions again.

import {
	type FacetHost,
	type JsonValue,
	type PiRoamPrincipal,
	type ThingId,
	uuidv7,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	type ConfigState,
	configFile,
	type KeptDeclaration,
	keyedThingId,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import type { ConfigRevision } from "./contract.ts";
import { messages } from "./messages.ts";
import { ModelsFile } from "./models-file.ts";
import type { ModelsFileValue } from "./models-file-schema.ts";
import {
	type EffectiveSetup,
	ModelProviderStore,
	ModelsKeeper,
	ProviderSetup,
	type StoredConfig,
} from "./own.server.ts";
import { configRoute, routeOf } from "./provider-config.ts";
import { sameJson } from "./same-json.ts";

/** No configuration: the provider's defaults. Never changed. */
export const NO_SETUP: EffectiveSetup = { kind: "none" };

/** Serves `ProviderSetup` on `host`. */
export function serveProviderSetup(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProviderSetup, ({ provider }, self) => {
		const store = self.get(ModelProviderStore, {});
		const things = self.get(Things, {});
		const keeper = self.get(ModelsKeeper, {});
		const config = self.liveQuery(store.configs.one, { provider }, { first: 1 });
		const state = self.follow(configFile(self, ModelsFile).attach);
		// Who keeps the thing and the Pi's id (its kept id's workspace), read once before the object is live.
		const opened = self.open(
			async (context) => ({
				kept: await things.keptOf({ thing: provider }, context),
				pi: await things.pi({}, context),
			}),
			() => {},
		);
		// The setup made for the configuration seen last: the same configuration is the same setup.
		let lastApp: { readonly of: StoredConfig; readonly setup: EffectiveSetup } | undefined;
		let lastFile: FileSetup | undefined;
		/** An app-made provider's setup: its configuration row's, or none. */
		const appSetup = (rows: readonly StoredConfig[]): EffectiveSetup => {
			const found = rows[0];
			if (found === undefined) return NO_SETUP;
			if (lastApp?.of.revision !== found.revision) {
				lastApp = {
					of: found,
					setup: { kind: "app", config: found, revision: found.revision, route: configRoute(found) },
				};
			}
			return lastApp.setup;
		};
		/** A kept provider's setup in state `now` (`keptSetup`), keeping the file setup made last. */
		const fileSetup = (
			now: ConfigState<ModelsFileValue, ModelsFileValue>,
			settled: readonly ThingId[],
			declarations: readonly KeptDeclaration[],
		): EffectiveSetup => {
			const next = keptSetup(provider, opened.value.pi, { now, settled, declarations }, lastFile);
			if (next.kind === "file") lastFile = next;
			return next;
		};
		return {
			// A query's rows and a file's entries are JSON (`unknown` in their schemas).
			setup: self.derive(
				[config, state, keeper.settled, keeper.declarations],
				([{ rows }, now, settled, declared]) =>
					(opened.value.kept === null ? appSetup(rows) : fileSetup(now, settled, declared)) as EffectiveSetup &
						JsonValue,
			),
		};
	});
}

/** What a kept provider's setup is read from: models.json's state now and the keeper's `settled` and declarations. */
export type KeptInputs = {
	readonly now: ConfigState<ModelsFileValue, ModelsFileValue>;
	readonly settled: readonly ThingId[];
	readonly declarations: readonly KeptDeclaration[];
};

/** A file setup (see `EffectiveSetup`). */
export type FileSetup = Extract<EffectiveSetup, { kind: "file" }>;

/**
 * Kept model provider `provider`'s setup in the Pi `pi` from `inputs`: its entry at its declaration's layer in the
 * state now while the keeper's `settled` holds it (its entry still wins and was applied), else `pending`. Its revision
 * is `last`'s (the file setup made last) when the entry and its layer are the same, field by field, else a new one.
 */
export function keptSetup(
	provider: ThingId,
	pi: WorkspaceId,
	{ now, settled, declarations }: KeptInputs,
	last: FileSetup | undefined,
): EffectiveSetup {
	if (!settledSet(settled).has(provider)) return PENDING;
	const declaration = declaredBy(declarations, pi).get(provider);
	if (declaration === undefined || (declaration.layer !== "admin" && declaration.layer !== "pi")) return PENDING;
	const layer = now.layers[declaration.layer];
	if (layer.kind !== "read" || !Object.hasOwn(layer.value.providers, declaration.key)) return PENDING;
	// The keeper checked it against pi's entry (`checkConfig`) before it was declared: a JSON record.
	const entry = layer.value.providers[declaration.key] as Record<string, unknown>;
	const same = last !== undefined && last.layer === declaration.layer && sameJson(last.entry, entry);
	return {
		kind: "file",
		entry,
		layer: declaration.layer,
		generation: now.generation,
		revision: same ? last.revision : (uuidv7() as ConfigRevision),
		// Checked against pi's entry: its route's fields are strings.
		route: routeOf(entry as Parameters<typeof routeOf>[0]),
	};
}

/** A kept provider's setup while its entry isn't in force. Never changed. */
const PENDING: EffectiveSetup = { kind: "pending", reason: messages.message("keptPending") };

/** Each declarations array the keeper published, by the id of the thing each declaration keeps (made once per array). */
const byThing = new WeakMap<readonly KeptDeclaration[], ReadonlyMap<ThingId, KeptDeclaration>>();

/** The keeper's declarations `declarations` by the id of the thing each keeps in the Pi `pi`: one keyed read a provider. */
function declaredBy(declarations: readonly KeptDeclaration[], pi: WorkspaceId): ReadonlyMap<ThingId, KeptDeclaration> {
	let found = byThing.get(declarations);
	if (found === undefined) {
		found = new Map(
			declarations.map((one) => [keyedThingId(pi, { kind: "keyed", thingKind: one.kind, key: one.key }), one]),
		);
		byThing.set(declarations, found);
	}
	return found;
}

/** Each `settled` array the keeper published, as a set (made once per array). */
const settledSets = new WeakMap<readonly ThingId[], ReadonlySet<ThingId>>();

/** `settled` as a set: one keyed read a provider. */
function settledSet(settled: readonly ThingId[]): ReadonlySet<ThingId> {
	let found = settledSets.get(settled);
	if (found === undefined) {
		found = new Set(settled);
		settledSets.set(settled, found);
	}
	return found;
}
