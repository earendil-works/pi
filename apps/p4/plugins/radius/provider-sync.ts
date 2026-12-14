// Radius's models in Pi (`RadiusModels`, `radius-models.ts`), kept by the Radius thing's models switch (`keepOne`):
// made in Global under a key, so turning the switch back on restores its id and saved model choices work again;
// neither turning it off nor deleting it by hand touches the Pi's sign-in or a standalone Radius model provider.

import { bool, type FacetHost, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { ProviderId } from "@earendil-works/p4/v1/providers";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { RadiusModels } from "./contract.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { radiusPlugin } from "./plugin.ts";

/** The switch and the deletion of Radius's models in Pi. */
export const ProviderSync = radiusPlugin.local("provider-sync", {
	// 4: the kept thing is the plugin's own kind's.
	version: 4,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		gone: method(obj({ thing: ProviderId })),
	},
});

/**
 * Version 2: the kept thing is a `RadiusModels`; version 1's was a `pi.providers.radius` model provider linked to the
 * Pi's sign-in, which a made one becomes `going`, so the next pass deletes it and makes the new one (one in the middle
 * of its make is forgotten). The switch stays.
 */
const Linked = radiusPlugin.document("linked-provider", {
	schema: Kept,
	version: 2,
	initial: FIRST_KEPT,
	persist: true,
	checkpointWhen: () => true,
	// Version 1 stored the same schema, checked when it was written.
	migrate: (old) => migrated(old as Kept),
});

/** Version 1's document `old` as version 2 keeps it (see `Linked`). */
function migrated(old: Kept): Kept {
	const { place } = old;
	if (place.kind === "made") return { on: old.on, place: { kind: "going", thing: place.thing } };
	return { on: old.on, place: place.kind === "making" ? { kind: "none" } : place };
}

/** The key of the one `RadiusModels` thing. */
export const MODELS_KEY = "models";

/** Keeps Radius's models in Global while the switch is on. */
export function serveProviderSync(host: FacetHost<P4Principal>): void {
	host.serve(ProviderSync, (_params, self) => {
		const things = self.get(Things, {});
		const keeping = keepOne(self, self.document(Linked), "model provider", async (ctx) => {
			const workspace = await things.pi({}, ctx);
			const by = { kind: "plugin", plugin: radiusPlugin.name } as const;
			const made = { workspace, by, key: MODELS_KEY, name: "Radius", input: {} };
			return (await makeThing(things, RadiusModels, made, ctx)).thing;
		});
		return {
			on: keeping.on,
			setOn: ({ on }, ctx) => keeping.setOn(on, ctx),
			gone: ({ thing }, ctx) => keeping.gone(thing, ctx),
		};
	});
}
