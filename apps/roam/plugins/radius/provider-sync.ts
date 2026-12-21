// Radius's models in Pi (`RadiusModels`), kept by the Radius thing's models switch: made in Global under a key, so
// turning the switch back on restores its id and saved model choices work again. Neither turning it off nor deleting
// it by hand touches the Pi's sign-in or a Radius model provider with its own sign-in.

import { bool, contribute, type FacetHost, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { builtInKindOf, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { LockedKeeps, makeThing, Things, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccount, RadiusModels } from "./contract.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { RADIUS_PROVIDER } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";

/**
 * The switch of Radius's models in Pi (`setOn` answered once Pi follows it, `writeSwitch` once written), and their
 * deletion.
 */
export const ProviderSync = radiusPlugin.local("provider-sync", {
	version: 4,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		writeSwitch: method(obj({ on: bool() })),
		gone: method(obj({ thing: ProviderId })),
	},
});

/**
 * Version 2: the kept thing is a `RadiusModels`; version 1's is a `pi.providers.radius` model provider that uses the
 * Pi's sign-in, which a made one becomes `going`, so the next pass deletes it and makes the new one. One in the middle
 * of its make stays `making`: the object deletes version 1's thing under its key as it opens (`V1_KEY`). The switch
 * stays.
 */
// Stored under version 1's name.
const ModelsSwitch = radiusPlugin.document("linked-provider", {
	schema: Kept,
	version: 2,
	initial: FIRST_KEPT,
	persist: true,
	checkpointWhen: () => true,
	// Version 1's document has the same schema, checked when it was written.
	migrate: (old) => migrated(old as Kept),
});

/** Version 1's document `old` as version 2 keeps it (see `ModelsSwitch`). */
function migrated(old: Kept): Kept {
	const { place } = old;
	return place.kind === "made" ? { on: old.on, place: { kind: "going", thing: place.thing } } : old;
}

/** The kind and key of version 1's thing: pi-ai's Radius model provider kind, made by the plugin under its key. */
const V1_KIND = builtInKindOf(RADIUS_PROVIDER)!;
const V1_KEY = radiusPlugin.id("models");

/** The key of the one `RadiusModels` thing. */
export const MODELS_KEY = "models";

/** Keeps Radius's models in Global while the switch is on. */
export function serveProviderSync(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProviderSync, (_params, self) => {
		const things = self.get(Things, {});
		const kept = self.document(ModelsSwitch);
		self.open(
			async (ctx) => {
				// A make a stop interrupted may have committed: version 1's thing has an id of its own kind and key (a
				// keyed make of this one's answers the one that stands). Only the plugin's keyed make has that id.
				if (kept.value.place.kind !== "making") return;
				const old = thingIdFor(await things.pi({}, ctx), V1_KIND, V1_KEY);
				if ((await things.nameOf({ thing: old }, ctx)) !== null) await things.remove({ thing: old }, ctx);
			},
			() => {},
		);
		const keeping = keepOne(self, kept, "models", RadiusModels.name, "model provider", async (ctx) => {
			const workspace = await things.pi({}, ctx);
			const by = { kind: "plugin", plugin: radiusPlugin.name } as const;
			const made = { workspace, by, key: MODELS_KEY, name: "Radius", input: {} };
			return (await makeThing(things, RadiusModels, made, ctx)).thing;
		});
		return {
			on: keeping.on,
			setOn: ({ on }, ctx) => keeping.setOn(on, ctx),
			writeSwitch: ({ on }, ctx) => keeping.writeSwitch(on, ctx),
			gone: ({ thing }, ctx) => keeping.gone(thing, ctx),
		};
	});

	// While the account's `models` switch is locked on, its models are kept: device policy refuses their removal, and a
	// removal or archive of a workspace holding them, until the lock goes (target §4, "Kept on by a lock").
	contribute(host, radiusPlugin.id("models-kept"), (object) =>
		object.contribute(LockedKeeps, {
			kind: RadiusModels.name,
			key: MODELS_KEY,
			lock: { kind: RadiusAccount.name, field: "models" },
		}),
	);
}
