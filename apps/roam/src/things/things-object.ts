// The things layer's promised server objects (target §2, §4, §10, §13, §21): `Things`, `People`, `WorkspaceKindOf`,
// `HasWorkspaceOfKind`, `RequestOutcomeOf`.
// All trusted, server code only: the store they forward to checks no caller.

import {
	type Context,
	type Contract,
	type Ctx,
	type FacetHost,
	type JsonValue,
	type KindName,
	type PiRoamPrincipal,
	type Reference,
	type Static,
	type ThingId,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import {
	AccessHandles,
	attachToWorld,
	HasWorkspaceOfKind,
	OneThing,
	People,
	RequestOutcomeOf,
	type RowFactsArgs,
	Things,
	ThingsStore,
	WorkspaceKindOf,
} from "./contract.server.ts";
import type { KeptClaim, Source } from "./contract.ts";
import type { Converted } from "./hooks.ts";
import { derivedId } from "./keyed-make.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import { messages } from "./messages.ts";
import { attachPulsed } from "./pulse-reads.ts";
import { type NamedThing, namedThing, type ThingByKey } from "./thing-by-key.ts";
import { isNotHere } from "./tree.ts";
import type { WorkspaceKind } from "./workspace.ts";

/** `RequestOutcomeOf`'s values with no outcome: one object each, so an unchanged one keeps its identity. */
const OPEN = { kind: "open" } as const;
const GONE = { kind: "gone" } as const;

/** Serves `Things`, `People`, `WorkspaceKindOf`, `RequestOutcomeOf` and `HasWorkspaceOfKind` on `host`. */
export function serveThingsObjects(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(Things, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			raise: (args, ctx) => store.raise(args, ctx),
			make: async (args, ctx) => ({ thing: await store.make(args, ctx) }),
			makeWorkspace: async (args, ctx) => ({ workspace: await store.makeWorkspace(args, ctx) }),
			remove: async ({ thing, kept }, ctx) => {
				// A keeper's removal: one write in Pi, where a kept thing lives; its check refuses a thing no longer the
				// keeper's from its file, one gone meanwhile included (`keptChanged`).
				if (kept !== undefined) {
					await store.remove({ workspace: await store.pi({}, ctx), thing, kept }, ctx);
					return null;
				}
				let [place] = (await store.places.one.page({ thing }, 1, ctx)).items;
				for (;;) {
					if (place === undefined) return null;
					try {
						await store.remove({ workspace: place.workspace, thing }, ctx);
						return null;
					} catch (error) {
						// `notHere`: gone meanwhile (done), or moved (removed where it lives now). A removal that succeeded
						// never looks again, so it never takes a thing made under the id after it; one refused where it
						// still is (an archived place's: the place stands, its rows aren't live) is refused for good.
						if (!isNotHere(error)) throw error;
						const [now] = (await store.places.one.page({ thing }, 1, ctx)).items;
						if (now !== undefined && now.workspace === place.workspace) throw error;
						place = now;
					}
				}
			},
			rename: (args, ctx) => store.rename(args, ctx),
			nameOf: async ({ thing }, ctx) => (await store.things.one.page({ thing }, 1, ctx)).items[0]?.name ?? null,
			owner: async (_args, ctx) => (await store.machineOwner({}, ctx)).person,
			answerOf: (args, ctx) => store.answerOf(args, ctx),
			archivedOf: (args, ctx) => store.archivedOf(args, ctx),
			hasWorkspaceOfKind: (args, ctx) => store.hasWorkspaceOfKind(args, ctx),
			beginRestore: (args, ctx) => store.beginRestore(args, ctx),
			endRestore: (args, ctx) => store.endRestore(args, ctx),
			markRestoreStuck: (args, ctx) => store.markRestoreStuck(args, ctx),
			stuckRestore: store.stuckRestore,
			restoring: store.restoring,
			kept: store.kept,
			keptOf: (args, ctx) => store.keptOf(args, ctx),
			offerDefaultApp: (args, ctx) => store.offerDefaultApp(args, ctx),
			setFacts: (args, ctx) => store.setFacts(args, ctx),
			factsOf: (args, ctx) => store.factsOf(args, ctx),
			pi: (args, ctx) => store.pi(args, ctx),
			kindOf: async ({ thing }, ctx) => (await store.things.one.page({ thing }, 1, ctx)).items[0]?.kind ?? null,
			markRuns: (args, ctx) => store.markRuns(args, ctx),
			settleRuns: (args, ctx) => store.settleRuns(args, ctx),
			judgedRow: (args, ctx) => store.judgedRow(args, ctx),
		};
	});
	host.serve(WorkspaceKindOf, ({ workspace }, self) => {
		const line = self.liveQuery(self.get(ThingsStore, {}).workspaces.one, { workspace }, { first: 1 });
		return { kind: self.derive([line], ([{ rows }]) => rows[0]?.kind ?? null) };
	});
	host.serve(RequestOutcomeOf, ({ request }, self) => {
		const row = self.liveQuery(self.get(ThingsStore, {}).requestOutcomes.one, { request }, { first: 1 });
		// No row: gone; a row's `null` outcome: open.
		return { outcome: self.derive([row], ([{ rows }]) => (rows.length === 0 ? GONE : (rows[0] ?? OPEN))) };
	});
	host.serve(HasWorkspaceOfKind, ({ kind }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const store = self.get(ThingsStore, {});
		return {
			// The method's rule, read again at each pulse of the kind's lines (`pulse-reads.ts`).
			exists: self.follow<boolean>((observer, ctx) =>
				attachToWorld(
					handles,
					(handle) =>
						attachPulsed(
							(pulses) => handle.kindPulse(kind, pulses, ctx),
							(context) => store.hasWorkspaceOfKind({ kind }, context),
							observer,
							ctx,
						),
					ctx,
				),
			) as Watchable<boolean>,
		};
	});
	host.serve(People, (_params, self) => {
		const store = self.get(ThingsStore, {});
		return {
			persons: store.personNames,
			named: async ({ person }, ctx) => {
				const [row] = (await store.persons.one.page({ person }, 1, ctx)).items;
				return row === undefined ? null : { person: row.person, name: row.name };
			},
			owner: (args, ctx) => store.machineOwner(args, ctx),
			createPerson: (args, ctx) => store.createPerson(args, ctx),
			syncPluginPeople: (args, ctx) => store.syncPluginPeople(args, ctx),
			syncPluginGroups: (args, ctx) => store.syncPluginGroups(args, ctx),
			setProviderGroups: (args, ctx) => store.setProviderGroups(args, ctx),
			redeemInvite: (args, ctx) => store.redeemInvite(args, ctx),
			spendInvite: (args, ctx) => store.spendInvite(args, ctx),
		};
	});
}

/** What `makeThing` takes besides the kind: where, the name, the input (typed `I`), who makes it. */
type MakeArgs<I> = {
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly input: I;
	readonly by: Source;
};

/**
 * Makes a thing of kind `Kind` as trusted server code (target §8): in `workspace`, named `name`, with `input` typed by
 * the kind, made by `by` (Admin of it when a person; a session's agents get no row on it). Answers its id. The input is
 * checked against the kind's schema in the store too (`checkValue`): the types serve the author, the check the wire.
 * With `key`, a thing the code keeps: its id derives from the key (`thingIdFor`), the same after a delete and a make
 * again; a live one of that id is answered and nothing made. With `fixed: true`, a new thing fixed from its first
 * commit, only in Pi and without a key. With `kept` (with a key, in Pi), a thing kept from a config file (see
 * `Things.make`): its kind's `making` gets it. With `prepared`, for a kind whose things run something, its input as
 * already prepared elsewhere (a keeper's placed entry): checked against the kind's `prepared` schema, used instead of
 * its `prepare`.
 */
export async function makeThing<C extends Contract, I, F>(
	things: Reference<typeof Things>,
	Kind: ThingKind<C, I, F>,
	args: MakeArgs<NoInfer<I>> & {
		readonly key?: string;
		readonly fixed?: true;
		readonly kept?: KeptClaim;
		readonly prepared?: JsonValue;
	},
	ctx: Context,
): Promise<{ readonly thing: IdOf<ThingKind<C, I, F>> }> {
	const { thing } = await things.make({ ...args, kind: Kind.name }, ctx);
	// The thing the make made of `Kind`: one of its things.
	return { thing: thing as IdOf<ThingKind<C, I, F>> };
}

/**
 * The id of the thing of kind `Kind` that server code keeps under `key` (`makeThing`'s `key`) in the Pi whose id is
 * `pi` (`Things.pi`), made or not.
 */
export function thingIdFor<C extends Contract, I, F>(
	pi: WorkspaceId,
	Kind: ThingKind<C, I, F>,
	key: string,
): IdOf<ThingKind<C, I, F>> {
	// A thing of `Kind` kept under `key`: one of its things.
	return derivedId(pi, Kind.name, key) as IdOf<ThingKind<C, I, F>>;
}

/**
 * The id of keyed thing `named` (`namedThing`'s read of a thing named by key in a config file) in the Pi whose id is
 * `pi` (`Things.pi`), made or not: `thingIdFor`'s derivation.
 */
export function keyedThingId(pi: WorkspaceId, named: Extract<NamedThing, { kind: "keyed" }>): ThingId {
	return derivedId(pi, named.thingKind, named.key);
}

/**
 * The thing a config file names by key (`ThingByKey`), as a seeded kind's `convert` takes it (target §4, "a seeded
 * kind's values and locks"): a keyed thing's id derived from Pi's, a seeded one's read once (not made yet: waiting on
 * its kind), one whose key doesn't read left out. Read once: nothing is followed. Server code, under the caller's
 * scoped root (a seeded thing's hold goes with it).
 */
export async function thingNamed(byKey: ThingByKey, ctx: Ctx<PiRoamPrincipal>): Promise<Converted<ThingId>> {
	const named = namedThing(byKey);
	switch (named.kind) {
		case "invalid":
			return { kind: "leftOut", why: messages.message("policyNotAThing") };
		case "keyed":
			return { kind: "converted", value: keyedThingId(await (await ctx.get(Things, {})).pi({}, ctx), named) };
		case "seeded": {
			const one = await ctx.get(OneThing, { kind: named.thingKind });
			const thing = await until(one.thing, () => true, ctx);
			return thing === "" ? { kind: "waiting", on: named.thingKind } : { kind: "converted", value: thing };
		}
	}
}

/**
 * Makes a workspace of workspace kind `Kind` as trusted server code (target §8): right below `workspace`, named `name`,
 * with `input` typed by the kind, made by `by` (Admin of it when a person; a session's agents get no row on it).
 * Answers its id.
 */
export async function makeWorkspace<I>(
	things: Reference<typeof Things>,
	Kind: WorkspaceKind<I>,
	args: MakeArgs<NoInfer<I>>,
	ctx: Context,
): Promise<{ readonly workspace: WorkspaceId }> {
	return things.makeWorkspace({ ...args, kind: Kind.name }, ctx);
}

/** A row's facts as a kind's plugin sets them (see `Things.setFacts`): those left out stay as they are. */
type RowFactsOf = Omit<Static<typeof RowFactsArgs>, "kind">;

/**
 * Publishes the facts of row `row` (a thing or a workspace) of kind `Kind` as its plugin's server code (target §14):
 * when it was last active, what it asks of its viewers, its summary (checked in the store against the kind's declared
 * summary). Its own commit, after the kind's: a kind publishes again at its start the facts of the rows it reconciles.
 * Refused for a row of another kind.
 */
export async function setRowFacts(
	things: Reference<typeof Things>,
	Kind: { readonly name: KindName },
	facts: RowFactsOf,
	ctx: Context,
): Promise<null> {
	return things.setFacts({ ...facts, kind: Kind.name }, ctx);
}
