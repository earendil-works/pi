// One thing the Radius plugin keeps in Pi while signed in to Radius (`keepOne`): Radius's MCP server or its models.
// While signed in and its switch is on, exactly one such thing made by the plugin lives in Pi: made at a sign-in, when
// the switch turns on, and at the start when missing. Turned off, the plugin deletes the one it made.
// A deletion the things layer refuses (the thing is in an archived place) leaves it the plugin's and the switch on, the
// call failing with the reason; one a stop interrupted is tried again by the next pass. Deleted by hand, it is
// remembered by turning the switch off, so it isn't made again; each pass checks the thing it names is still there.
// Moved by an owner (to narrow who gets it), it stays the plugin's; signed out, it stays. One an owner made by hand is
// left alone. Passes run one after another. Server code of this plugin only.
//
// Device policy may lock the switch (the Radius account's field, `account-lock.ts`): every write of it is checked at its
// commit, and while it is locked on the thing is kept (`LockedKeeps`: its removal refused, wire and server alike). So a
// thing deleted while locked on (by server code, or found missing at a start) clears only the place, and a pass makes
// it again; a removal refused because a lock came in after the switch turned off puts the place back as made, the
// switch as it stands: the owner turning it off is told why, a pass nobody waits for (a restart finding the removal
// going) reports nothing; an owner's write of the switch and its pass are one job, so no other pass carries out the
// change the owner waits to hear of. A change of device policy's part for the kept kind tries a make a restriction
// refused again (never a switch-off), at its turn in the line. While a lock on the account is being applied or held
// closed (`effectsOpen`), Pi follows no switch: nothing is made or deleted (a restored switch on isn't acted on before
// the lock's push lands); a pass runs once it opens.

import {
	bool,
	type Ctx,
	type KindName,
	lit,
	obj,
	type PiRoamPrincipal,
	reportError,
	type Self,
	type SingletonHandle,
	type Static,
	ThingId,
	union,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import {
	effectsOpen,
	isKeptRefusal,
	isLockRefusal,
	type PolicySlice,
	policySlice,
	policySnapshot,
	sameSlice,
	ThingKinds,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { type AccountSwitch, accountLock } from "./account-lock.ts";
import { RadiusAccess } from "./contract.server.ts";
import { RadiusAccount } from "./contract.ts";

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

/**
 * What keeping one thing gives its object: the switch; turning it, answered once Pi follows it (`setOn`) or once it is
 * written, its pass started and not waited for (`writeSwitch`: a `pi.json` push, which must not wait on effects); and
 * what the thing's deletion tells.
 */
export type Keeping = {
	readonly on: Watchable<boolean>;
	setOn(on: boolean, ctx: Ctx<PiRoamPrincipal>): Promise<null>;
	writeSwitch(on: boolean, ctx: Ctx<PiRoamPrincipal>): Promise<null>;
	gone(thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<null>;
};

/**
 * Keeps one thing of kind `kind` in `self`'s object (see the file's head): its switch and place in `kept` (the object's
 * document of `Kept`), a thing made by `make` (in Pi under its key, the id the make answers; `undefined`: none made
 * now), `what` naming it in reports.
 */
export function keepOne(
	self: Self<PiRoamPrincipal>,
	kept: SingletonHandle<Kept>,
	field: AccountSwitch,
	kind: KindName,
	what: string,
	make: (ctx: Ctx<PiRoamPrincipal>) => Promise<ThingId | undefined>,
): Keeping {
	const access = self.registry(RadiusAccess);
	const things = self.get(Things, {});
	const lock = accountLock(self);
	// Pi follows the switch only while no lock on the account is being applied or held closed.
	const open = effectsOpen(self, RadiusAccount.name);
	let line: Promise<unknown> = Promise.resolve();

	/** Changes the document by `change`, refused at its commit while a lock keeps the switch (`field`) as it is. */
	const write = (change: { on?: boolean; place?: Place }, ctx: Ctx<PiRoamPrincipal>) =>
		self.tx(async (tx) => {
			const draft = await tx.draft(kept);
			const from = draft.on;
			if (change.on !== undefined) draft.on = change.on;
			if (change.place !== undefined) draft.place = change.place;
			const to = draft.on;
			tx.check(() => lock(field, from, to, ctx));
		}, ctx);

	/**
	 * Clears the place of thing `thing` (gone) and turns the switch off, so it isn't made again; while a lock keeps the
	 * switch on, the place alone, if it still names `thing`: a pass makes it again (answers whether it was locked).
	 */
	const forget = async (thing: ThingId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> => {
		try {
			await write({ on: false, place: NONE }, ctx);
			return false;
		} catch (error) {
			if (!isLockRefusal(error)) throw error;
			const { place } = kept.value;
			if ((place.kind === "made" || place.kind === "going") && place.thing === thing)
				await write({ place: NONE }, ctx);
			return true;
		}
	};

	/**
	 * Puts the place back as made with thing `thing` after its removal was refused while going: the switch on too (a
	 * refusal of the place, an archived one), or, while a lock keeps the switch as it is, the place alone.
	 */
	const keepMade = async (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => {
		const now = kept.value.place;
		if (now.kind !== "going" || now.thing !== thing) return;
		const made: Place = { kind: "made", thing };
		try {
			await write({ on: true, place: made }, ctx);
		} catch (error) {
			if (!isLockRefusal(error)) throw error;
			await write({ place: made }, ctx);
		}
	};

	/** Deletes the plugin's thing `thing`; none is the plugin's once it is gone (unless another is meanwhile). */
	const removeOne = async (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => {
		await things.remove({ thing }, ctx);
		const { place } = kept.value;
		if (place.kind === "going" && place.thing === thing) await write({ place: NONE }, ctx);
	};

	/**
	 * The thing the document names, checked against the world: one gone while the document didn't hear (deleted while
	 * being made, or its deletion's word lost) is deleted by hand (the switch off) when it was made, and none when it was
	 * going; one still there while going (its deletion didn't finish) is deleted again.
	 */
	const reconcile = async (ctx: Ctx<PiRoamPrincipal>) => {
		const { place } = kept.value;
		if (place.kind !== "made" && place.kind !== "going") return;
		if ((await things.nameOf({ thing: place.thing }, ctx)) !== null) {
			if (place.kind === "going") await removeGoing(place.thing, ctx);
			return;
		}
		if (place.kind === "made") await forget(place.thing, ctx);
		else await write({ place: NONE }, ctx);
	};

	/**
	 * Removes thing `thing`, going; refused (a lock keeping it came in after the switch turned off, or its place is
	 * archived), the place is made again and the refusal thrown: an owner turning the switch off learns why.
	 */
	const removeGoing = async (thing: ThingId, ctx: Ctx<PiRoamPrincipal>) => {
		try {
			await removeOne(thing, ctx);
		} catch (error) {
			await keepMade(thing, ctx);
			throw error;
		}
	};

	/**
	 * Makes the plugin's thing and claims the one its make answers (none made: none); a failed make leaves none, for the
	 * next pass.
	 */
	const makeOne = async (ctx: Ctx<PiRoamPrincipal>) => {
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

	/** Makes Pi follow the switch: on and connected, one thing; off, none of the plugin's; nothing while closed. */
	const follow = async (ctx: Ctx<PiRoamPrincipal>) => {
		if (!open.value) return;
		await reconcile(ctx);
		const { on, place } = kept.value;
		if (!on) {
			if (place.kind !== "made") return;
			await write({ place: { kind: "going", thing: place.thing } }, ctx);
			// Refused (it lives in an archived place, or a lock keeping it came in): it stays the plugin's.
			await removeGoing(place.thing, ctx);
		} else if (access.value !== undefined && (place.kind === "none" || place.kind === "making")) {
			await makeOne(ctx);
		}
	};

	/** Runs `job` after every earlier job settled: one at a time, in the order asked. */
	const inLine = <T>(job: () => Promise<T>): Promise<T> => {
		const run = line.then(job, job);
		line = run.catch(() => undefined);
		return run;
	};

	/**
	 * A job nobody waits for (a pass by default), its failure reported as `failed`: not a removal a lock refused (the
	 * thing is kept, as device policy says; a restart finding it going does the same), nor one its context's end cut
	 * short.
	 */
	const unawaited = (failed: string, ctx: Ctx<PiRoamPrincipal>, job = () => follow(ctx)) =>
		inLine(job).catch((error: unknown) => {
			if (ctx.abortSignal?.aborted !== true && !isKeptRefusal(error)) reportError(failed, error, ctx);
		});

	// The access's first value (the start), each change (a connect) and the effects opening: a pass.
	const passFor = (ctx: Ctx<PiRoamPrincipal>) => unawaited(`radius: the ${what} was not made`, ctx);
	self.on(access, (_call, ctx) => passFor(ctx));
	self.on(open, ({ value }, ctx) => (value ? passFor(ctx) : undefined));
	/**
	 * The make a restriction may have refused, tried again: at the head of the line (an earlier pass may have made it
	 * meanwhile), only while the switch is on and no thing is the plugin's. It never carries out a switch-off: that is
	 * its own pass's, so whoever turned the switch hears how it went.
	 */
	const retryMake = (ctx: Ctx<PiRoamPrincipal>) =>
		unawaited(`radius: the ${what} was not made`, ctx, async () => {
			const { on, place } = kept.value;
			if (on && (place.kind === "none" || place.kind === "making")) await follow(ctx);
		});
	// Device policy's part for the kept kind changed (a restriction that refused its make lifted, say): its make tried
	// again. The last part seen is kept, so a change folded with others is never lost; an edit that changes nothing of it
	// asks none.
	const kinds = self.registry(ThingKinds);
	let seen: PolicySlice | undefined;
	self.on(policySnapshot(self), ({ value: now }, ctx) => {
		const facts = kinds.value.get(kind)?.value.policy;
		if (now === undefined || facts === undefined) return;
		const slice = policySlice(now, facts);
		const changed = seen !== undefined && !sameSlice(seen, slice);
		seen = slice;
		return changed ? retryMake(ctx) : undefined;
	});
	return {
		on: self.derive([kept], ([{ on }]) => on),
		// The owner's write and its pass are one job: no other pass carries out the change the owner waits to hear of.
		setOn: async (on, ctx) => {
			await inLine(async () => {
				await write({ on }, ctx);
				await follow(ctx);
			});
			return null;
		},
		writeSwitch: async (on, ctx) => {
			await write({ on }, ctx);
			void unawaited(`radius: a ${what} pass failed`, ctx);
			return null;
		},
		gone: async (thing, ctx) => {
			const { on, place } = kept.value;
			if (place.kind === "made" && place.thing === thing) {
				// Deleted by hand: the switch turns off, so it isn't made again; while locked on, it is made again, the
				// pass not awaited (it waits for this deletion's end).
				if (await forget(thing, ctx)) void unawaited(`radius: a ${what} pass failed`, ctx);
			} else if (place.kind === "going" && place.thing === thing) {
				await write({ place: NONE }, ctx);
				// Turned on again while it was going: one is made now, not awaited (the pass may wait on this hook).
				if (on) void unawaited(`radius: a ${what} pass failed`, ctx);
			}
			return null;
		},
	};
}
