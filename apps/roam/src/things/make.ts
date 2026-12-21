// The make path (target §4, §8): what `makeThing`, `Workspace.makeThing` and `Workspace.makeWorkspace` go through.
// The whole make keeps to the kind's registration it looked up: the input is checked against its `input` (a trust
// boundary), and the commit is refused when a part's registration is no longer that one (an uninstall, a reinstall or a
// reload of its plugin; another plugin's reload doesn't). For a caller over the wire, `makes` is checked before
// anything is written and again at the commit. Every part's kind and input are checked before the first `making`.
//
// A part is written down (`pending-makes.ts`) before its `making` when it has something to clear if the make doesn't
// stand: its kind has a `deleted`, or it is a thing, whose `making` may write secrets. When a `making` throws or the
// commit is refused, every part whose `making` started has its kind's `deleted` run as the `pi.things.retire` job,
// started under the store's own context so a cancelled call still clears what it prepared; no `made` runs.

import {
	type Ctx,
	forbidden,
	invalid,
	type JsonValue,
	type KindName,
	type MessageData,
	type PiRoamPrincipal,
	type PluginName,
	type Schema,
	type TableItem,
	type ThingId,
	type ThingOrWorkspaceId,
	type Tx,
	uuidv7,
	type ViewId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { checkValue } from "@earendil-works/pi-roam/v1/server";
import type { Asks } from "./access-rules.ts";
import type { Reads } from "./caches.ts";
import type { Checked, Permission } from "./checks.ts";
import type { KindHook, RegisteredKind } from "./contract.server.ts";
import type { Caller, KeptClaim, KeptFrom, Source } from "./contract.ts";
import { pluginOfName } from "./contract.ts";
import type { MakingAnswer, RegisteredHooks, WorkspaceMakingAnswer, WorkspaceThing } from "./hooks.ts";
import { staleConfig } from "./kept.ts";
import type { KindFacts } from "./kind-facts.ts";
import { type MakeRefusal, mayMake } from "./makes.ts";
import { messages, NEEDS_RUNG } from "./messages.ts";
import type { MadeAs, PendingMake, PendingMakesRun } from "./pending-makes.ts";
import { makeBlock, type PolicyNow, policyRefusal } from "./policy.ts";
import type { ThingRuns } from "./policy-compile.ts";
import { type AsServer, checkRequirements, type Requirement, runChecks } from "./requires.ts";
import { admin } from "./rungs.ts";
import { type Changes, NO_VIEW, opensColumnsOf } from "./tables.ts";
import { belowRefusal, type Made, makeRefusal, makeWorkspaceRefusal, type TreeWrites } from "./tree.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/**
 * What the make path needs of the store: the registries now, one write (its check, when given, at the write's turn in
 * its commit), the tree's writes and the pending makes.
 */
export type MakeStore = {
	kinds(): ReadonlyMap<KindName, TableItem<RegisteredKind>>;
	workspaceKinds(): ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>;
	hooks(): ReadonlyMap<KindName, TableItem<KindHook>>;
	write<R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Ctx<PiRoamPrincipal>, checked?: Checked): Promise<R>;
	/** Refuses while a restore is under way (`restores.ts`): a make's entry, before anything is prepared. */
	refuseWrite(): void;
	/** Why `caller` may not make kind `kind` in `workspace` now (one question of the World, not live): none, they may. */
	makeRefusal(
		workspace: WorkspaceId,
		caller: Caller,
		kind: KindName,
		ctx: Ctx<PiRoamPrincipal>,
	): Promise<MakeRefusal | undefined>;
	/**
	 * Whether `generation` is config file `file`'s current state (`ServerRuntime.config.current`): synchronous, for a
	 * kept make's fence before its `making` and in its commit's check.
	 */
	configCurrent(file: string, generation: number): boolean;
	/** The installed policy now; refused `unavailable` while none is (`policyNow`): synchronous, for a commit's check. */
	policy(): PolicyNow;
	/** Runs a `check` requirement as the server. */
	readonly asServer: AsServer;
	readonly tree: TreeWrites;
	readonly pending: PendingMakesRun;
};

/**
 * What a make is asked for (target §8's `makeThing` and `makeWorkspace`, with names): a thing of a thing kind, or a
 * workspace of a workspace kind (`makes`); `caller` when it comes over the wire (`Workspace.makeThing`,
 * `Workspace.makeWorkspace`): only a kind the caller's `makes` offers there at the commit is made. The things a
 * workspace is made with are named only by its workspace kind's `making`.
 */
export type MakeRequest<O extends "thing" | "workspace" = "thing" | "workspace"> = {
	readonly makes: O;
	readonly kind: KindName;
	readonly workspace: WorkspaceId;
	readonly name: string;
	readonly input: unknown;
	readonly by: Source;
	readonly caller?: Caller;
	/** A server make in Pi with no derived id (`ThingsStore.make`). */
	readonly fixed?: true;
	/**
	 * A kept make's claim (`ThingsStore.make`, target §8 "Kept things"): its keeper, layer and file written in its first
	 * commit, which commits only while the claim's generation is the file's current one.
	 */
	readonly kept?: KeptClaim;
	/**
	 * A server make's value of what the thing runs as its kind prepared it elsewhere (a keeper's placed entry), checked
	 * against the kind's `prepared` schema and used instead of its `prepare` (`ThingsStore.make`, target §4 "Device
	 * policy").
	 */
	readonly prepared?: JsonValue;
	/**
	 * A thing make's only (`ThingsStore.make`): the id derived from its key (`keyed-make.ts`), whose claim and wait keep
	 * any other make of it away; none: a new one.
	 */
	readonly thing?: ThingId;
};

/** The kind a make is of, as the make path resolves it: a thing kind's data or a workspace kind's, and its plugin. */
export type MakeTarget =
	| { readonly kind: "thing"; readonly info: RegisteredKind; readonly plugin: PluginName }
	| { readonly kind: "workspace"; readonly info: WorkspaceKindInfo; readonly plugin: PluginName };

/**
 * How a make is written: `commit` writes it and answers the id that stands; `structure` throws why it may not, in the
 * write's check after the caller's permission (`undefined`: the commit decides it in its body, a store write).
 */
export type MakeWrite = {
	readonly commit: (tx: Tx, made: Made, target: MakeTarget) => Promise<ThingOrWorkspaceId>;
	readonly structure: ((reads: Reads, made: Made, target: MakeTarget) => void) | undefined;
};

/**
 * One part of a make (the thing or workspace asked for, or one of the things the workspace is made with): what its jobs
 * know of it, its kind's hooks as registered when the make read them, whether its `making` started written down (only
 * then is there anything to clear: its kind has a `deleted`, or it is a thing), and, for a thing, what device policy
 * judges of it (`policy`: none for a workspace) and what it runs once prepared (`runs`: none for a kind whose things
 * run nothing).
 */
type Part = {
	readonly make: PendingMake;
	readonly hooks: KindHook | undefined;
	/** A kept make's claim (the made thing's own part only): its file's state must stay current until the commit. */
	readonly kept: KeptClaim | undefined;
	started: boolean;
	readonly policy: PartPolicy | undefined;
	runs: ThingRuns | undefined;
};

/** Who device policy judges a thing part for (`makeBlock`): its kind's facts and who asks (the claim is the part's). */
type PartPolicy = {
	readonly facts: KindFacts;
	readonly caller: "wire" | "server";
};

/** A thing a workspace is made with, prepared for the commit: its part, what the tree writes, its input as checked. */
type PreparedThing = { readonly part: Part; readonly made: Made<ThingId>; readonly input: unknown };

/**
 * Makes what `request` asks for (the file's head), written by `write` (the tree's `make`/`makeWorkspace` decided by the
 * write's check, by default; the one thing's `makeOne`, which decides in its body). Answers the id that stands.
 */
export async function make<O extends "thing" | "workspace">(
	store: MakeStore,
	request: MakeRequest<O>,
	ctx: Ctx<PiRoamPrincipal>,
	write: MakeWrite = treeMakeWrite(store),
): Promise<MadeId<O>> {
	// Nothing of a make runs while a restore is under way (its `making`, its pending job); the commit checks again.
	store.refuseWrite();
	// The kind as its plugin registered it, read before the first wait: its data (`target`) and its hooks contribution,
	// the registration the make keeps to (a kind's data and hooks come from one contributor, so a reload or an
	// uninstall replaces the contribution; another plugin's reload leaves it, as `one.ts` keys).
	const target = targetOf(store, request);
	checkInput(target.info.input, request.input, request.kind);
	// A kept make decided from a state of its file no longer current prepares nothing; its commit checks again.
	if (request.kept !== undefined) fresh(store, request.kept);
	const kept = keptFromClaim(request.kept);
	const thing = request.thing ?? newId(target);
	const hooks = store.hooks().get(request.kind)?.value;
	const wire = request.caller === undefined || request.caller.kind === "server" ? undefined : request.caller;
	// The kind is checked before anything is written or prepared, the refusal naming why, and again in the commit
	// (target §8).
	const refused = wire === undefined ? undefined : await store.makeRefusal(request.workspace, wire, request.kind, ctx);
	if (refused !== undefined) throw mayNotMake(request, refused);
	// What a thing runs, resolved once after the caller's Make (its `prepare` may place a folder), judged by device
	// policy at `making`'s boundary and again in the commit.
	const ran =
		target.kind === "thing"
			? await preparedOf(
					hooks,
					request.kind,
					request.input,
					request.prepared,
					{ workspace: request.workspace, by: request.by },
					ctx,
				)
			: undefined;
	const own: Part = {
		make: { thing, workspace: request.workspace, kind: request.kind },
		hooks,
		kept: request.kept,
		started: false,
		policy:
			target.kind === "thing"
				? { facts: target.info.policy, caller: wire === undefined ? "server" : "wire" }
				: undefined,
		runs: ran?.runs,
	};
	const parts = [own];
	try {
		const answer =
			target.kind === "workspace"
				? workspaceAnswerOf(
						await prepare(
							store,
							own,
							"workspace",
							(hooks) => {
								const workspace = thing as WorkspaceId;
								const made = {
									thing: workspace,
									workspace,
									parent: request.workspace,
									name: request.name,
									input: request.input,
								};
								return hooks.makingWorkspace?.({ ...made, by: request.by }, ctx);
							},
							ctx,
						),
					)
				: thingAnswerOf(
						await prepare(
							store,
							own,
							"thing",
							(hooks) =>
								hooks.makingThing?.(
									{
										thing: thing as ThingId,
										workspace: request.workspace,
										input: request.input,
										by: request.by,
										kept,
										prepared: ran?.prepared,
									},
									ctx,
								),
							ctx,
						),
					);
		// Things a workspace is made with: its kind's `making`'s (`newId` made a workspace's id).
		const things =
			target.kind === "workspace"
				? await prepareThings(
						store,
						thing as WorkspaceId,
						target.info,
						answer.things,
						{ by: request.by, caller: wire === undefined ? "server" : "wire" },
						parts,
						ctx,
					)
				: [];
		// Just before the commit: what no commit can read (the workspace kind's own checks).
		await runChecks(answer.requires, store.asServer, ctx);
		const made: Made = {
			...request,
			thing,
			view: answer.view,
			opensApp: answer.opensApp,
			showsThings: answer.showsThings,
			private: answer.private,
			fixed: request.fixed ?? false,
			kept,
			runs: ran?.runs,
			plugin: target.plugin,
		};
		const stands = await store.write(
			async (tx) => {
				const id = await write.commit(tx, made, target);
				if (id !== thing) return id;
				// A workspace kind's `made` gets no input: the make stores none.
				if (own.hooks?.made !== undefined) {
					const madeAs: MadeAs =
						target.kind === "thing" ? { of: "thing", input: request.input } : { of: "workspace" };
					store.pending.commit(tx, own.make, madeAs, request.by);
				}
				for (const one of things) {
					await store.tree.make(tx, one.made);
					if (one.part.hooks?.made !== undefined) {
						store.pending.commit(tx, one.part.make, { of: "thing", input: one.input }, request.by);
					}
				}
				return id;
			},
			ctx,
			{
				...(wire === undefined ? {} : { permission: offered(request, wire) }),
				structure: (asks: Asks) => {
					for (const part of parts) {
						unchanged(store, part);
						allowed(store, part);
					}
					write.structure?.(asks.reads, made, target);
					privateRefusal(asks, made);
					checkRequirements(asks, answer.requires);
				},
			},
		);
		// Another one thing won meanwhile: what `making` prepared for this id is cleared.
		if (stands !== thing) await undo(store, parts);
		else for (const part of parts) store.pending.settled(part.make.thing);
		// The id `newId` made for the request's sort (a workspace's for a workspace kind), or the one thing that won.
		return stands as MadeId<O>;
	} catch (error) {
		await undo(store, parts);
		throw error;
	}
}

/** The id a make of sort `O` answers: a thing's or a workspace's. */
export type MadeId<O extends "thing" | "workspace"> = O extends "thing" ? ThingId : WorkspaceId;

/** A new id of `target`'s sort: where a requested thing's or workspace's id is made. */
function newId(target: MakeTarget): ThingOrWorkspaceId {
	const id = uuidv7();
	return target.kind === "workspace" ? (id as WorkspaceId) : (id as ThingId);
}

/** What `making` answered (none: no `making`, or it answered nothing), as the commit takes it. */
type Prepared = {
	readonly view: ViewId;
	/** A workspace's: whether `view` names an app (Opens with an app). */
	readonly opensApp: boolean;
	readonly showsThings: boolean | undefined;
	readonly private: boolean | undefined;
	readonly things: readonly WorkspaceThing[];
	readonly requires: readonly Requirement[];
};

/** A thing kind's `making` answer as the commit takes it: its view only. */
// biome-ignore lint/suspicious/noConfusingVoidType: a `making` hook may answer nothing (`async () => { ... }`).
function thingAnswerOf(answer: MakingAnswer | void): Prepared {
	return {
		view: answer?.view ?? NO_VIEW,
		opensApp: false,
		showsThings: undefined,
		private: undefined,
		things: [],
		requires: [],
	};
}

/**
 * A workspace kind's `making` answer as the commit takes it: its Opens with, Private, its default for things from
 * above, the things it is made with and requirements (target §8).
 */
// biome-ignore lint/suspicious/noConfusingVoidType: a `making` hook may answer nothing (`async () => { ... }`).
function workspaceAnswerOf(answer: WorkspaceMakingAnswer | void): Prepared {
	return {
		...opensColumnsOf(answer?.opensWith ?? null),
		showsThings: answer?.showsThings,
		private: answer?.private,
		things: answer?.things ?? [],
		requires: answer?.requires ?? [],
	};
}

/**
 * Runs `part`'s `making` for its sort `makes` (`run`: its kind's `makingThing` or `makingWorkspace`, called with the
 * make's arguments), only while its registration is the one the make read (a changed one refuses the make before
 * anything was prepared: no `deleted`). It is written down first (its `pi.things.making` job, a commit of its own)
 * where a make that does not stand (a crash, a throw, a refused commit) has something to clear: its kind has a
 * `deleted`, or it is a thing (its `making` may write secrets, which its retirement clears). A workspace kind's `making`
 * without a `deleted` only computes its answer (a project's Private, from its input): the workspace part has
 * nothing to clear and no job (the things it is made with have theirs, each by its kind). Answers what it answered
 * (none: its kind has no `making`).
 */
async function prepare<A>(
	store: MakeStore,
	part: Part,
	makes: "thing" | "workspace",
	run: (hooks: RegisteredHooks) => Promise<A> | undefined,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<A | undefined> {
	const hooks = part.hooks;
	if (hooks === undefined || (makes === "thing" ? hooks.makingThing : hooks.makingWorkspace) === undefined) {
		allowed(store, part);
		return undefined;
	}
	// Both sorts share `pi.things.making`; only an ordinary Thing may acquire secrets before commit (its job is what lets
	// it, and its retirement clears them), so a thing is always written down; a workspace only with a `deleted`.
	const clears = hooks.deleted !== undefined || makes === "thing";
	if (clears) await store.pending.begin({ ...part.make, makes }, ctx);
	unchanged(store, part);
	// Device policy at `making`'s boundary: nothing is prepared for a thing it refuses.
	allowed(store, part);
	part.started = clears;
	return await run(hooks);
}

/**
 * The things `things` new workspace `workspace` of workspace kind `holder` is made with, by `by` (target §8: fixed ones
 * and starter things; `caller`: whether the workspace's make came over the wire, as device policy judges them), added
 * to `parts`, then each prepared in turn (what it runs, its kind's `making`). Before any of their `making`
 * starts, each gets a new id, and its kind's data and hooks are read in one step with its input's check, the
 * registration the make keeps to (`unchanged`); refused (`invalid`): a kind no plugin registers now, two of one kind,
 * an input its kind's schema refuses, a kind that only shapes workspaces made below in a leaf (`belowRefusal`, as a
 * make there is: the new workspace's kind is the registration the make keeps to).
 */
async function prepareThings(
	store: MakeStore,
	workspace: WorkspaceId,
	holder: WorkspaceKindInfo,
	things: readonly WorkspaceThing[],
	{ by, caller }: { readonly by: Source; readonly caller: "wire" | "server" },
	parts: Part[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly PreparedThing[]> {
	const kinds = new Set<KindName>();
	const resolved = things.map(({ kind, name, input, fixed }) => {
		if (kinds.has(kind.name)) throw invalid("args", `things: two things of ${kind.name} for one workspace`);
		kinds.add(kind.name);
		const registered = store.kinds().get(kind.name);
		if (registered === undefined) throw invalid("args", `things: no kind ${kind.name} for a workspace's thing`);
		belowRefusal(registered.value, holder, workspace);
		checkInput(registered.value.input, input, kind.name);
		// A thing the workspace is made with: its id is made here.
		const thing = uuidv7() as ThingId;
		const facts = registered.value.policy;
		const part: Part = {
			make: { thing, workspace, kind: kind.name },
			hooks: store.hooks().get(kind.name)?.value,
			kept: undefined,
			started: false,
			policy: { facts, caller },
			runs: undefined,
		};
		const made: Made<ThingId> = {
			thing,
			kind: kind.name,
			name,
			workspace,
			by,
			view: NO_VIEW,
			fixed,
			kept: null,
			runs: undefined,
			plugin: pluginOfName(registered.value.name),
		};
		return { part, made, input };
	});
	parts.push(...resolved.map(({ part }) => part));
	const prepared: PreparedThing[] = [];
	for (const { part, made, input } of resolved) {
		const ran = await preparedOf(part.hooks, made.kind, input, undefined, { workspace, by }, ctx);
		// What it runs, now known: judged with the part (`allowed`) and written with the thing.
		part.runs = ran?.runs;
		const answer = await prepare(
			store,
			part,
			"thing",
			(hooks) =>
				hooks.makingThing?.({ thing: made.thing, workspace, input, by, kept: null, prepared: ran?.prepared }, ctx),
			ctx,
		);
		prepared.push({ part, input, made: { ...made, view: thingAnswerOf(answer).view, runs: ran?.runs } });
	}
	return prepared;
}

/**
 * Thing kind `kind`'s input `input` as prepared by its policy hooks (`hooks`), and what it runs (none: the kind's things
 * run nothing): `given` (a keeper's placed value, checked against the kind's `prepared` schema: a trust boundary) or
 * the kind's own `prepare`, run once.
 */
async function preparedOf(
	hooks: KindHook | undefined,
	kind: KindName,
	input: unknown,
	given: JsonValue | undefined,
	make: { readonly workspace: WorkspaceId; readonly by: Source },
	ctx: Ctx<PiRoamPrincipal>,
): Promise<{ readonly prepared: unknown; readonly runs: ThingRuns } | undefined> {
	const runs = hooks?.policy?.restrict?.runs;
	if (runs === undefined) return undefined;
	if (given !== undefined) {
		const failed = checkValue(runs.prepared, given);
		if (failed !== undefined) throw invalid("args", `things: prepared value of ${kind}: ${failed}`);
	}
	// A JSON `null` is a value the kind's schema may allow: only an absent one is prepared here.
	const prepared = given === undefined ? await runs.prepare(input, make, ctx) : given;
	return { prepared, runs: runs.runsOf(prepared) };
}

/**
 * Throws (`forbidden`, its policy's reason) when device policy refuses thing part `part` now (`makeBlock`): at
 * `making`'s boundary and in the commit's check, at its turn. A workspace part has nothing to judge.
 */
function allowed(store: MakeStore, part: Part): void {
	const judged = part.policy;
	if (judged === undefined) return;
	// A thing part's id is a thing's (`policy` is only a thing's).
	const block = makeBlock(
		store.policy(),
		judged.facts,
		part.make.thing as ThingId,
		part.runs,
		part.kept ?? null,
		judged.caller,
	);
	if (block !== undefined) throw policyRefusal(part.make.kind, block);
}

/**
 * Throws (`invalid`, `makeRefused`) unless `part`'s kind's registration (its hooks contribution, by identity: a kind's
 * data and hooks come from one contributor, so a reload or an uninstall replaces it) is still the one the make read,
 * and (`staleConfig`) unless a kept make's file is still at the state it was decided from: checked right before its
 * `making` starts (after its pending job's commit, so a state that changed meanwhile prepares nothing) and in the
 * commit's check, at its turn, whoever makes it.
 */
function unchanged(store: MakeStore, part: Part): void {
	if (store.hooks().get(part.make.kind)?.value !== part.hooks)
		throw invalid("args", `things: ${part.make.kind} changed while it was made`, {
			message: messages.message("makeRefused"),
		});
	if (part.kept !== undefined) fresh(store, part.kept);
}

/**
 * The make does not stand (a `making` threw, its commit was refused, another one thing won): each part whose `making`
 * started has its kind's `deleted` written down; every part's `making` job settles.
 */
async function undo(store: MakeStore, parts: readonly Part[]): Promise<void> {
	for (const { make, started } of parts) {
		if (started) await store.pending.undo({ thing: make.thing, kind: make.kind });
		else store.pending.settled(make.thing);
	}
}

/** Who keeps a thing a make with `claim` makes, as its row and its kind's `making` get it; `null`: not a kept make. */
function keptFromClaim(claim: KeptClaim | undefined): KeptFrom | null {
	return claim === undefined ? null : { keeper: claim.keeper, layer: claim.layer, file: claim.file };
}

/** Throws (`staleConfig`) unless the generation `claim` was decided from is its file's current one. */
function fresh(store: MakeStore, claim: KeptClaim): void {
	if (!store.configCurrent(claim.file, claim.generation)) throw staleConfig(claim.file);
}

/** Throws (`invalid`) unless `input` fits `schema`, kind `kind`'s input: a trust boundary of the kind's. */
function checkInput(schema: Schema, input: unknown, kind: KindName): void {
	const failed = checkValue(schema, input);
	if (failed !== undefined) throw invalid("args", `things: input of ${kind}: ${failed}`);
}

/**
 * The refusal of a make `makes` doesn't offer (target §8): `forbidden`, its message why (`makeRefusalOf`; the
 * commit's own check, racing a change, says `mayNotMake`).
 */
function mayNotMake(request: MakeRequest, why: MakeRefusal = { key: "mayNotMake" }): Error {
	return forbidden(`things: no Make for ${request.kind} in ${request.workspace} (${why.key})`, {
		message: refusalMessage(why),
	});
}

/** What a make refusal says: the rung it needs, the layer of a policy's refusal, or its key alone. */
function refusalMessage(why: MakeRefusal): MessageData {
	switch (why.key) {
		case "makeNeedsRung":
			return messages.message(NEEDS_RUNG[why.rung]);
		case "policyInvalid":
		case "policyNoMake":
		case "policyNotListed":
		case "policyLocked":
			return messages.message(why.key, why.by);
		default:
			return messages.message(why.key);
	}
}

/**
 * The commit's check for a caller over the wire (target §8): `makes` offers them the kind in the workspace, at the
 * write's turn; refused with `mayNotMake`.
 */
function offered(request: MakeRequest, caller: Caller): Permission {
	return {
		allowed: (asks) => {
			const makes = asks.answer(request.workspace, request.workspace, caller)?.makes ?? [];
			return mayMake(makes, { name: request.kind });
		},
		refusal: () => mayNotMake(request),
	};
}

/**
 * Refuses a Private workspace a session's agents make without Admin at its parent (target §8): rows from above stop at
 * a Private place and agents get no maker row, so they would make a place they can't reach. The new session's own
 * agents' Editor row is theirs, not the maker's: it counts for nothing here.
 */
function privateRefusal(asks: Asks, made: Made): void {
	if (made.private !== true || made.by.kind !== "agent") return;
	const agents = asks.who({ kind: "agent", session: made.by.session });
	if (asks.roleAt(agents, made.workspace).role === admin) return;
	throw forbidden(`things: making ${made.kind} Private in ${made.workspace} needs Admin there (agents)`, {
		message: messages.message("makePrivateNeedsAdmin"),
	});
}

/** The ordinary tree write and its structural checks, also used when a Make settles a request. */
export function treeMakeWrite(store: MakeStore): MakeWrite {
	return {
		commit: (tx, made, target) => committed(store.tree, tx, made, target),
		structure: (reads, made, target) => refusalOf(store, reads, made, target),
	};
}

/** Why `made` may not be made now, read through the write's step (`tree.ts`'s refusals): its target's rules. */
function refusalOf(store: MakeStore, reads: Reads, made: Made, target: MakeTarget): void {
	const workspaceKind = (kind: KindName) => store.workspaceKinds().get(kind)?.value;
	if (target.kind === "thing") makeRefusal(reads, workspaceKind, made, target.info);
	else makeWorkspaceRefusal(reads, workspaceKind, made);
}

/** The tree's write of `made`: a workspace kind's line, or a thing kind's thing and link. */
async function committed(tree: TreeWrites, tx: Tx, made: Made, target: MakeTarget): Promise<ThingOrWorkspaceId> {
	// `newId` made `made.thing` of the target's sort.
	if (target.kind === "workspace") await tree.makeWorkspace(tx, made as Made<WorkspaceId>, target.info);
	else await tree.make(tx, made as Made<ThingId>);
	return made.thing;
}

/**
 * The kind `request` asks for, of its sort: a thing kind as `ThingKinds` has it, a workspace kind as `WorkspaceKinds`
 * has it; `invalid` for one no plugin registers.
 */
function targetOf(store: MakeStore, request: MakeRequest): MakeTarget {
	if (request.makes === "thing") {
		const registered = store.kinds().get(request.kind);
		if (registered === undefined) throw invalid("args", `things: no kind ${request.kind}`);
		return { kind: "thing", info: registered.value, plugin: pluginOfName(registered.value.name) };
	}
	const registered = store.workspaceKinds().get(request.kind);
	if (registered === undefined) throw invalid("args", `things: no workspace kind ${request.kind}`);
	return { kind: "workspace", info: registered.value, plugin: pluginOfName(registered.value.name) };
}
