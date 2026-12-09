// The Radius model provider the plugin keeps in Pi (`ProviderSync`, server code of this plugin only). While the Pi is
// signed in and its switch is on (it is until an owner turns it off), exactly one Radius model provider made by the
// plugin lives in Pi: made by the owner, named "Radius models", at a sign-in, when the switch is turned on, and at the start
// when it is missing. Turned off, the plugin deletes the one it made; on again, it makes one again. Deleted by hand, it
// is remembered by turning the switch off, so it isn't made again. Signed out, it stays (its `info` says to sign in
// again). Only the plugin's own one is tracked: a provider an owner made from "+ New" is left alone. Passes run one
// after another.

import {
	bool,
	type Ctx,
	type FacetHost,
	lit,
	method,
	obj,
	type P4Principal,
	reportError,
	type Static,
	union,
} from "@earendil-works/p4/v1";
import { makeThing, RadiusAccess, Things } from "@earendil-works/p4/v1/server";
import { RadiusModelProvider, RadiusModelProviderId } from "./contract.ts";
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

/**
 * Where the plugin's provider is: none, being made (its `making` claims the thing), made (its thing), or being deleted
 * by the plugin (its thing).
 */
const Place = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("making") }),
	obj({ kind: lit("made"), thing: RadiusModelProviderId }),
	obj({ kind: lit("going"), thing: RadiusModelProviderId }),
]);

/** Where the plugin's provider is (see `Place`). */
type Place = Static<typeof Place>;

/** No provider of the plugin's. */
const NONE: Place = { kind: "none" };

/** The switch, and where the plugin's provider is. */
const Provided = radiusPlugin.document("provider", {
	schema: obj({ on: bool(), place: Place }),
	version: 1,
	initial: () => ({ on: true, place: NONE }),
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
});

/** The plugin's provider being made. */
const MAKING: Place = { kind: "making" };

/** What the plugin names its provider. */
const NAME = "Radius models";

/** Serves `ProviderSync` on `host`. */
export function serveProviderSync(host: FacetHost<P4Principal>): void {
	host.serve(ProviderSync, (_params, self) => {
		const provided = self.document(Provided);
		const access = self.registry(RadiusAccess);
		const things = self.get(Things, {});
		let line: Promise<unknown> = Promise.resolve();

		/** Changes the document by `change`. */
		const write = (change: { on?: boolean; place?: Place }, ctx: Ctx<P4Principal>) =>
			provided.change((draft) => {
				if (change.on !== undefined) draft.on = change.on;
				if (change.place !== undefined) draft.place = change.place;
			}, ctx);

		/** Makes the plugin's provider in Pi by the owner; a failed make leaves none, for the next pass. */
		const make = async (ctx: Ctx<P4Principal>) => {
			await write({ place: MAKING }, ctx);
			try {
				const workspace = await things.pi({}, ctx);
				const by = { kind: "person", person: await things.owner({}, ctx) } as const;
				await makeThing(things, RadiusModelProvider, { workspace, name: NAME, input: {}, by }, ctx);
			} catch (error) {
				if (provided.value.place.kind === "making") await write({ place: NONE }, ctx);
				throw error;
			}
		};

		/** Makes Pi follow the switch: on and signed in, one provider; off, none of the plugin's. */
		const follow = async (ctx: Ctx<P4Principal>) => {
			const { on, place } = provided.value;
			if (!on) {
				if (place.kind !== "made") return;
				await write({ place: { kind: "going", thing: place.thing } }, ctx);
				await things.remove({ thing: place.thing }, ctx);
			} else if (access.value !== undefined && (place.kind === "none" || place.kind === "making")) {
				await make(ctx);
			}
		};

		/** A pass after every earlier one settled. */
		const pass = (ctx: Ctx<P4Principal>) => {
			const run = line.then(
				() => follow(ctx),
				() => follow(ctx),
			);
			line = run.catch(() => undefined);
			return run;
		};

		// The access's first value (the start) and each change (a sign-in): a pass.
		self.on(access, async (_call, ctx) => {
			await pass(ctx).catch((error: unknown) => {
				if (ctx.abortSignal?.aborted !== true) reportError("radius: the model provider was not made", error, ctx);
			});
		});
		return {
			on: self.derive([provided], ([{ on }]) => on),
			setOn: async ({ on }, ctx) => {
				await write({ on }, ctx);
				await pass(ctx);
				return null;
			},
			made: async ({ thing }, ctx) => {
				// Only the plugin's own make claims it: a provider made by hand meanwhile is no `making`.
				if (provided.value.place.kind === "making") await write({ place: { kind: "made", thing } }, ctx);
				return null;
			},
			gone: async ({ thing }, ctx) => {
				const { on, place } = provided.value;
				if (place.kind === "made" && place.thing === thing) {
					// Deleted by hand: the switch turns off, so it isn't made again.
					await write({ on: false, place: NONE }, ctx);
				} else if (place.kind === "going" && place.thing === thing) {
					await write({ place: NONE }, ctx);
					// Turned on again while it was going: one is made now, not awaited (the pass may wait on this hook).
					if (on)
						void pass(ctx).catch((error: unknown) => reportError("radius: a provider pass failed", error, ctx));
				}
				return null;
			},
		};
	});
}
