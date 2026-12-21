// Radius's models in Pi (`RadiusModels`), kept by the Radius thing's models switch: made in Global under a key, so
// turning the switch back on restores its id and saved model choices work again. Neither turning it off nor deleting
// it by hand touches the Pi's sign-in or a Radius model provider with its own sign-in.

import { bool, contribute, type FacetHost, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { LockedKeeps, makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { RadiusAccount, RadiusModels } from "./contract.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { radiusPlugin } from "./plugin.ts";

/**
 * The switch of Radius's models in Pi (`setOn` answered once Pi follows it, `writeSwitch` once written), and their
 * deletion.
 */
export const ProviderSync = radiusPlugin.local("provider-sync", {
	version: 1,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		writeSwitch: method(obj({ on: bool() })),
		gone: method(obj({ thing: ProviderId })),
	},
});

/** The models switch and where its `RadiusModels` thing is (`Kept`); stored under an older name, `linked-provider`. */
const ModelsSwitch = radiusPlugin.document("linked-provider", {
	schema: Kept,
	version: 1,
	initial: FIRST_KEPT,
	persist: true,
	checkpointWhen: () => true,
});

/** The key of the one `RadiusModels` thing. */
export const MODELS_KEY = "models";

/** Keeps Radius's models in Global while the switch is on. */
export function serveProviderSync(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(ProviderSync, (_params, self) => {
		const things = self.get(Things, {});
		const kept = self.document(ModelsSwitch);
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
