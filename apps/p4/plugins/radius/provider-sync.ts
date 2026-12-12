// The Radius model provider the plugin keeps in Pi (`ProviderSync`, server code of this plugin only; how it is kept:
// `kept-thing.ts`): named "Radius models", made by the owner under the key `models`, so it comes back under the same id
// when it is made again and every model choice naming it works again; its kind's making claims it (`made`), its
// deletion tells `gone`.

import { bool, type FacetHost, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { RadiusModelProvider, RadiusModelProviderId } from "./contract.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { radiusPlugin } from "./plugin.ts";

/**
 * The provider sync: whether it is `on`, `setOn` (answered once Pi follows it), and what the provider kind's hooks tell
 * it: `made` (before a make's commit) and `gone` (after a delete).
 */
export const ProviderSync = radiusPlugin.local("provider-sync", {
	version: 1,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		made: method(obj({ thing: RadiusModelProviderId })),
		gone: method(obj({ thing: RadiusModelProviderId })),
	},
});

/** The switch, and where the plugin's provider is. */
const Provided = radiusPlugin.document("provider", {
	schema: Kept,
	version: 1,
	initial: FIRST_KEPT,
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** What the plugin names its provider. */
const NAME = "Radius models";

/** The key the plugin's provider is made under: its id derives from it (`thingIdFor`). */
const KEY = "models";

/** Serves `ProviderSync` on `host`. */
export function serveProviderSync(host: FacetHost<P4Principal>): void {
	host.serve(ProviderSync, (_params, self) => {
		const things = self.get(Things, {});
		const keeping = keepOne(self, self.document(Provided), "model provider", async (ctx) => {
			const workspace = await things.pi({}, ctx);
			const by = { kind: "person", person: await things.owner({}, ctx) } as const;
			const made = { workspace, name: NAME, input: {}, by, key: KEY };
			// Its kind's making claimed it (`made`); one that stood already is claimed here.
			return (await makeThing(things, RadiusModelProvider, made, ctx)).thing;
		});
		return {
			on: keeping.on,
			setOn: ({ on }, ctx) => keeping.setOn(on, ctx),
			made: ({ thing }, ctx) => keeping.made(thing, ctx),
			gone: ({ thing }, ctx) => keeping.gone(thing, ctx),
		};
	});
}
