// One thing the Radius plugin keeps in Pi while the Pi is signed in to Radius (`keepOne`): Radius's MCP server
// (`mcp-sync.ts`) and Radius's models (`provider-sync.ts`). While signed in and its switch is on, exactly one such
// thing made by the plugin lives in Pi: made at a sign-in, when the switch is turned on, and at the start when it is
// missing. Turned off, the plugin deletes the one it made; on again, it makes one again. A deletion the things layer
// refuses (the thing lives in an archived place) leaves it the plugin's and the switch on, the call failing with the
// reason; one that didn't finish (a stop meanwhile) is tried again by the next pass. Deleted by hand, it is remembered
// by turning the switch off, so it isn't made again; each pass checks the thing it names is still there (a deletion it
// didn't hear of counts the same). Moved by an owner (into a project, to narrow who gets it), it stays the plugin's.
// Signed out, it stays. Only the plugin's own one is tracked: one an owner made by hand is left alone. Passes run one
// after another. Server code of this plugin only.

import {
	bool,
	type Ctx,
	lit,
	obj,
	type P4Principal,
	reportError,
	type Self,
	type SingletonHandle,
	type Static,
	ThingId,
	union,
	type Watchable,
} from "@earendil-works/p4/v1";
import { Things } from "@earendil-works/p4/v1/server";
import { RadiusAccess } from "./contract.server.ts";

/**
 * Where the plugin's thing is: none, being made (claimed once its make answers; a crash meanwhile makes it again, and a
 * keyed make answers the one that stands), made (its thing), or being deleted by the plugin (its thing).
 */
const Place = union([
	obj({ kind: lit("none") }),
	obj({ kind: lit("making") }),
	obj({ kind: lit("made"), thing: ThingId }),
	obj({ kind: lit("going"), thing: ThingId }),
]);

/** Where the plugin's thing is (see `Place`). */
type Place = Static<typeof Place>;

/** A kept thing's document: the switch, and where the plugin's thing is. */
export const Kept = obj({ on: bool(), place: Place });

/** A kept thing's document (see `Kept`). */
export type Kept = Static<typeof Kept>;

/** A kept thing's document at first: the switch on, no thing. */
export const FIRST_KEPT = (): Kept => ({ on: true, place: NONE });

/** No thing of the plugin's. */
const NONE: Place = { kind: "none" };

/** The plugin's thing being made. */
const MAKING: Place = { kind: "making" };

/** What keeping one thing gives its object: the switch, turning it, and what the thing's deletion tells. */
export type Keeping = {
	readonly on: Watchable<boolean>;
	setOn(on: boolean, ctx: Ctx<P4Principal>): Promise<null>;
	gone(thing: ThingId, ctx: Ctx<P4Principal>): Promise<null>;
};

/**
 * Keeps one thing in `self`'s object (see the file's head): its switch and place in `kept` (the object's document of
 * `Kept`), a thing made by `make` (in Pi under its key, the id the make answers; `undefined`: none made now), `what`
 * naming it in reports.
 */
export function keepOne(
	self: Self<P4Principal>,
	kept: SingletonHandle<Kept>,
	what: string,
	make: (ctx: Ctx<P4Principal>) => Promise<ThingId | undefined>,
): Keeping {
	const access = self.registry(RadiusAccess);
	const things = self.get(Things, {});
	let line: Promise<unknown> = Promise.resolve();

	/** Changes the document by `change`. */
	const write = (change: { on?: boolean; place?: Place }, ctx: Ctx<P4Principal>) =>
		kept.change((draft) => {
			if (change.on !== undefined) draft.on = change.on;
			if (change.place !== undefined) draft.place = change.place;
		}, ctx);

	/** Deletes the plugin's thing `thing`; none is the plugin's once it is gone (unless another is meanwhile). */
	const removeOne = async (thing: ThingId, ctx: Ctx<P4Principal>) => {
		await things.remove({ thing }, ctx);
		const { place } = kept.value;
		if (place.kind === "going" && place.thing === thing) await write({ place: NONE }, ctx);
	};

	/**
	 * The thing the document names, checked against the world: one gone while the document didn't hear (deleted while
	 * being made, or its deletion's word lost) is deleted by hand (the switch off) when it was made, and none when it was
	 * going; one still there while going (its deletion didn't finish) is deleted again.
	 */
	const reconcile = async (ctx: Ctx<P4Principal>) => {
		const { place } = kept.value;
		if (place.kind !== "made" && place.kind !== "going") return;
		if ((await things.nameOf({ thing: place.thing }, ctx)) !== null) {
			if (place.kind === "going") await removeOne(place.thing, ctx);
			return;
		}
		await write(place.kind === "made" ? { on: false, place: NONE } : { place: NONE }, ctx);
	};

	/**
	 * Makes the plugin's thing and claims the one its make answers (none made: none); a failed make leaves none, for the
	 * next pass.
	 */
	const makeOne = async (ctx: Ctx<P4Principal>) => {
		await write({ place: MAKING }, ctx);
		let thing: ThingId | undefined;
		try {
			thing = await make(ctx);
		} catch (error) {
			if (kept.value.place.kind === "making") await write({ place: NONE }, ctx);
			throw error;
		}
		await write({ place: thing === undefined ? NONE : { kind: "made", thing } }, ctx);
		// Deleted right after its make: its `gone` found the place `making` and did nothing.
		await reconcile(ctx);
	};

	/** Makes Pi follow the switch: on and connected, one thing; off, none of the plugin's. */
	const follow = async (ctx: Ctx<P4Principal>) => {
		await reconcile(ctx);
		const { on, place } = kept.value;
		if (!on) {
			if (place.kind !== "made") return;
			await write({ place: { kind: "going", thing: place.thing } }, ctx);
			try {
				await removeOne(place.thing, ctx);
			} catch (error) {
				// Refused (it lives in an archived place, say): it stays the plugin's, and the switch on, as it stands.
				const now = kept.value.place;
				if (now.kind === "going" && now.thing === place.thing) await write({ on: true, place }, ctx);
				throw error;
			}
		} else if (access.value !== undefined && (place.kind === "none" || place.kind === "making")) {
			await makeOne(ctx);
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

	// The access's first value (the start) and each change (a connect): a pass.
	self.on(access, async (_call, ctx) => {
		await pass(ctx).catch((error: unknown) => {
			if (ctx.abortSignal?.aborted !== true) reportError(`radius: the ${what} was not made`, error, ctx);
		});
	});
	return {
		on: self.derive([kept], ([{ on }]) => on),
		setOn: async (on, ctx) => {
			await write({ on }, ctx);
			await pass(ctx);
			return null;
		},
		gone: async (thing, ctx) => {
			const { on, place } = kept.value;
			if (place.kind === "made" && place.thing === thing) {
				// Deleted by hand: the switch turns off, so it isn't made again.
				await write({ on: false, place: NONE }, ctx);
			} else if (place.kind === "going" && place.thing === thing) {
				await write({ place: NONE }, ctx);
				// Turned on again while it was going: one is made now, not awaited (the pass may wait on this hook).
				if (on) void pass(ctx).catch((error: unknown) => reportError(`radius: a ${what} pass failed`, error, ctx));
			}
			return null;
		},
	};
}
