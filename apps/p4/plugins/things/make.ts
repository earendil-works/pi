// The make path (target §4, §8): what `makeThing`, `Workspace.makeThing` and a kind's one thing go through. The
// input is checked against the registered kind's (or family member's) `input`, a trust boundary; for a caller over the
// wire, the pair it asks for is checked against its `makes` before anything is written; a new id; the make is written
// down (`pending-makes.ts`, phase `making`); `making` runs, the family's then the family member's (a throw makes
// nothing; a workspace family member's gets the new workspace and its parent, and may answer its resolved input,
// `showsThings` and its view; a member that declares a resolved input and gets none from `making` is refused unless the
// input fits it; an answer's `view` becomes the thing's Opens with); then one commit writes the thing (a workspace: its
// line; its first config, the input's `config` or `{}`, target §7), its link, the default ticks but those `without`
// names, the maker's rows (decision 90), and the pending make as committed. The commit is checked first: for a caller
// over the wire, that `makes` still offers the pair there (so presence and Make still hold); for every caller, that the
// kind's hooks and the family member's registration are the ones the make started with (an uninstall, a reinstall or a
// reload of their plugin refuse it; another plugin's reload doesn't), and the tree's rules (the parent and every
// workspace above it there, a leaf holds no workspaces, `madeIn`, one nearest-stacking thing per workspace). When a
// `making` throws or the commit is refused, the `deleted` of each part whose `making` started (the one that threw
// included) runs as the lifecycle's `things.retire` job, in the reverse order (started under the store's own context,
// so a cancelled call still clears what it prepared). After the commit `made` runs, retried until it succeeds
// (`pending-makes.ts`).

import {
	type Ctx,
	forbidden,
	invalid,
	type P4Principal,
	type Schema,
	type TableItem,
	type Tx,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import type { ThingHook } from "./contract.server.ts";
import { type Caller, type Source, WORKSPACE_KIND } from "./contract.ts";
import { type Declared, declaredOf, type FamilyMembersTable } from "./family.ts";
import type { Making, ServerHooks, WorkspaceMakingAnswer } from "./hooks.ts";
import type { KindInfo } from "./kind.ts";
import type { HookPart } from "./lifecycle.ts";
import { type Makes, type MemberOfKind, mayMake } from "./makes.ts";
import { messages } from "./messages.ts";
import { hookArgsOf, type PendingMakesRun } from "./pending-makes.ts";
import type { Checked } from "./store.ts";
import type { Changes } from "./tables.ts";
import type { Made, TreeWrites } from "./tree.ts";
import type { Without, WorkspaceMemberData } from "./workspace.ts";

/**
 * What the make path needs of the store: the registries now, one write (checked first in the same operation of the
 * index, when given), the tree's writes and the pending makes.
 */
export type MakeStore = {
	kinds(): ReadonlyMap<string, TableItem<KindInfo>>;
	familyMembers(): FamilyMembersTable;
	hooks(): ReadonlyMap<string, TableItem<ThingHook>>;
	write<R>(fn: (tx: Tx, changes: Changes) => Promise<R>, ctx: Ctx<P4Principal>, checked?: Checked<R>): Promise<R>;
	/** What `caller` may make in `workspace` now (one question of the access index, not live). */
	makes(workspace: string, caller: Caller, ctx: Ctx<P4Principal>): Promise<Makes>;
	readonly tree: TreeWrites;
	readonly pending: PendingMakesRun;
};

/**
 * What a make is asked for (target §8's `makeThing`, with names); `caller` when it comes over the wire
 * (`Workspace.makeThing`): only a pair the caller's `makes` offers there at the commit is made.
 */
export type MakeRequest = {
	readonly kind: string;
	readonly familyMember?: string;
	readonly workspace: string;
	readonly name: string;
	readonly input: unknown;
	readonly by: Source;
	readonly without?: Without;
	readonly caller?: Caller;
};

/**
 * What every family member declares that the make path reads: its version, its input's schema, its config's schema (a
 * `defineThingFamily` member's; a workspace member and a `defineThing` kind declare none) and the schema of the input
 * its `making` resolves (a workspace member's that declares one).
 */
type MemberData = {
	readonly version: number;
	readonly input: Schema;
	readonly config?: Schema;
	readonly resolved?: Schema;
};

/**
 * One family member of a kind, as the make path resolves it: its name, data, declaration, server hooks, its
 * registration (its registry entry, `NO_MEMBER` for a `defineThing` kind's: compared at the commit) and its plugin.
 */
type Member = {
	readonly name: string;
	readonly data: MemberData;
	readonly declared: Declared;
	readonly hooks: ServerHooks<unknown> | undefined;
	readonly registration: object;
	readonly plugin: string;
};

/** The member registration of a `defineThing` kind's make: none (its one member is the kind). */
const NO_MEMBER: object = {};

/**
 * Makes the thing `request` asks for (the file's head); `commit` writes it (the tree's `make`/`makeWorkspace`, or the
 * one thing's `makeOne`) and answers the id that stands. Answers it.
 */
export async function make(
	store: MakeStore,
	request: MakeRequest,
	ctx: Ctx<P4Principal>,
	commit: (tx: Tx, changes: Changes, made: Made, data: unknown) => Promise<string> = (tx, changes, made, data) =>
		committed(store.tree, tx, changes, made, data),
): Promise<string> {
	// The kind and its family member as their plugins registered them: one generation, read before the first wait.
	const registration = store.kinds().get(request.kind);
	if (registration === undefined) throw invalid("args", `things: no kind ${request.kind}`);
	const member = memberOf(store, registration, request.familyMember);
	// The registrations the commit compares: the kind's hooks contribution (a reloaded facet registers new hooks under
	// the same declaration) and the member's entry; another plugin's reload leaves both as they are (as `one.ts` keys).
	const generation = generationOf(store, request.kind, member);
	// A trust boundary of the kind's: its input is checked against the schema it (or its family member) declared.
	const failed = checkValue(member.data.input, request.input);
	if (failed !== undefined) throw invalid("args", `things: input of ${member.name}: ${failed}`);
	const config = firstConfig(member.name, member.data, request.input);
	const wire = request.caller === undefined || request.caller.kind === "server" ? undefined : request.caller;
	// The pair is checked before anything is written or prepared, and again in the commit (target §8).
	if (wire !== undefined && !mayMake(await store.makes(request.workspace, wire, ctx), ...pairOf(request, member))) {
		throw mayNotMake(request, member);
	}
	const thing = crypto.randomUUID();
	const parts: readonly { readonly part: HookPart; readonly hooks: ServerHooks<unknown> | undefined }[] = [
		{ part: "kind", hooks: store.hooks().get(request.kind)?.value },
		{ part: "member", hooks: member.hooks },
	];
	// The parts whose `making` started, the one that threw included: only theirs prepared anything to clear.
	const started: HookPart[] = [];
	const declared = { memberVersion: member.declared.version, memberFingerprint: member.declared.fingerprint };
	const undo = () =>
		store.pending.undo({ thing, kind: request.kind, familyMember: member.name, ...declared, parts: started });
	const pending = {
		thing,
		workspace: request.workspace,
		kind: request.kind,
		familyMember: member.name,
		version: member.declared.version,
		fingerprint: member.declared.fingerprint,
	};
	// The jobs a make needs, only where a part has the hook: a crash's cleanup (what it runs: which part started is
	// unknown then, the file's head), and the `made` after the commit.
	const making = parts.filter(({ hooks }) => hooks?.making !== undefined).map(({ part }) => part);
	const madeJob = parts.some(({ hooks }) => hooks?.made !== undefined);
	if (making.length > 0) await store.pending.begin({ ...pending, parts: making }, ctx);
	// A registration that changed since the make started refuses it: before each part's `making`, and in the commit.
	const unchanged = () => {
		if (!sameGeneration(generationOf(store, request.kind, member), generation)) {
			throw invalid("args", `things: ${member.name} changed while it was made`, {
				message: messages.message("makeRefused"),
			});
		}
	};
	try {
		const args = hookArgsOf(request.kind, { ...pending, input: request.input, by: request.by });
		const answer = await makingOf(parts, started, args, member, unchanged, ctx);
		const thingMade: Made = {
			...request,
			thing,
			familyMember: member.name,
			version: member.declared.version,
			fingerprint: member.declared.fingerprint,
			config,
			without: request.without,
			view: answer.view,
			showsThings: answer.showsThings,
			plugin: member.plugin,
		};
		const stands = await store.write(
			async (tx, changes) => {
				unchanged();
				const id = await commit(tx, changes, thingMade, member.data);
				if (id === thing && madeJob) store.pending.commit(tx, pending, answer.input, request.by);
				return id;
			},
			ctx,
			wire === undefined ? undefined : offered(request, wire, member, ctx),
		);
		// Another one thing won meanwhile: what `making` prepared for this id is cleared.
		if (stands !== thing) await undo();
		else store.pending.settled(thing);
		return stands;
	} catch (error) {
		await undo();
		throw error;
	}
}

/** What the `making` hooks answered together: the resolved input, the view and whether things from above show. */
type Prepared = { readonly input: unknown; readonly view: string; readonly showsThings: boolean | undefined };

/**
 * Runs each part's `making` with `args` (the family's, then the member's: its answer wins), recording each part in
 * `started` before it runs; before each, `unchanged` refuses a registration that changed since the make started (so a
 * hook whose plugin went never starts). A member that declares a `resolved` input gets the input as checked only if it
 * fits that schema (no `making` answered one): `made` must get what the declaration says (target §8).
 */
async function makingOf(
	parts: readonly { readonly part: HookPart; readonly hooks: ServerHooks<unknown> | undefined }[],
	started: HookPart[],
	args: ReturnType<typeof hookArgsOf>,
	member: Member,
	unchanged: () => void,
	ctx: Ctx<P4Principal>,
): Promise<Prepared> {
	let view = "";
	let input: unknown;
	let showsThings: boolean | undefined;
	for (const { part, hooks } of parts) {
		if (hooks?.making === undefined) continue;
		unchanged();
		started.push(part);
		// The registry keeps a part's hooks without its kind: a workspace member's `making` answers the wider
		// `WorkspaceMakingAnswer`, any other the `MakingAnswer` it contains.
		const answer = (await hooks.making(args as Making<unknown>, ctx)) as WorkspaceMakingAnswer<unknown>;
		if (answer?.view !== undefined) view = answer.view;
		if (answer?.input !== undefined) input = answer.input;
		if (answer?.showsThings !== undefined) showsThings = answer.showsThings;
	}
	if (input === undefined && member.data.resolved !== undefined) {
		const unresolved = checkValue(member.data.resolved, args.input);
		if (unresolved !== undefined) {
			throw invalid("args", `things: ${member.name}'s making resolved no input: ${unresolved}`);
		}
	}
	// A resolution of `null` stands as `null`: only no answer falls back to the input.
	return { input: input === undefined ? args.input : input, view, showsThings };
}

/** What a make's commit compares with what it started with: the kind's hooks contribution and the member's entry. */
type Generation = { readonly hooks: object | undefined; readonly member: object | undefined };

/** The registrations of `kind` and of `member`'s family member now (see `Generation`). */
function generationOf(store: MakeStore, kind: string, member: Member): Generation {
	const entry =
		member.registration === NO_MEMBER ? NO_MEMBER : store.familyMembers().get(kind)?.get(member.name)?.value;
	return { hooks: store.hooks().get(kind)?.value, member: entry };
}

/** Whether two generations are the same registrations, by identity. */
function sameGeneration(a: Generation, b: Generation): boolean {
	return a.hooks === b.hooks && a.member === b.member;
}

/** The pair a make asks for, as `mayMake` takes it: the kind and the family member (a `defineThing` kind's: itself). */
function pairOf(
	request: MakeRequest,
	member: Member,
): [{ readonly name: string }, MemberOfKind<{ readonly name: string }>] {
	return [{ name: request.kind }, { name: member.name, family: request.kind }];
}

/** The refusal of a make `makes` doesn't offer (target §8): `forbidden`, `mayNotMake`. */
function mayNotMake(request: MakeRequest, member: Member): Error {
	return forbidden(`things: no Make for ${member.name} of ${request.kind} in ${request.workspace}`, {
		message: messages.message("mayNotMake"),
	});
}

/**
 * The commit's check for a caller over the wire (target §8): `makes` offers them the pair in the workspace now, asked
 * in the same operation as the write; refused with `mayNotMake`.
 */
function offered(request: MakeRequest, caller: Caller, member: Member, ctx: Ctx<P4Principal>): Checked<string> {
	return {
		allowed: async (asks) => {
			const makes = (await asks.answer(request.workspace, request.workspace, caller, ctx))?.makes ?? [];
			return mayMake(makes, ...pairOf(request, member));
		},
		refused: () => {
			throw mayNotMake(request, member);
		},
	};
}

/**
 * A new thing's first config (target §7): its input's `config`, a field reserved for it (`null` too, when its schema
 * takes it), else `{}`; checked against the member's config schema (a trust boundary, before any `making` runs: a
 * declaration makes the field the config schema itself, and the server installs no member whose schema refuses `{}`,
 * so a refusal here is a member declared outside those rules). A member without a config (a workspace's, a
 * `defineThing` kind's) starts with `{}`.
 */
function firstConfig(name: string, data: MemberData, input: unknown): unknown {
	if (data.config === undefined) return {};
	// The input is checked against the member's input schema: an object (`checkFamilyMember`), `config` its own field.
	const config = Object.hasOwn(input as object, "config") ? (input as { readonly config: unknown }).config : {};
	const failed = checkValue(data.config, config);
	if (failed !== undefined) throw invalid("args", `things: config of ${name}: ${failed}`);
	return config;
}

/** The tree's write of `made`: a workspace family member's line, or any other thing's link. */
async function committed(tree: TreeWrites, tx: Tx, changes: Changes, made: Made, data: unknown): Promise<string> {
	if (made.kind === WORKSPACE_KIND) {
		// The workspace family's members are declared with its helper (`workspace.ts`), so their data is a member's.
		await tree.makeWorkspace(tx, changes, made, data as WorkspaceMemberData);
	} else await tree.make(tx, changes, made);
	return made.thing;
}

/**
 * The family member `familyMember` of `info`'s kind: a `defineThing` kind's one, named as the kind (no name, or its
 * own); a family's as the server's registry has it (`invalid` for one no plugin registers).
 */
function memberOf(
	store: MakeStore,
	{ value: info, plugin }: TableItem<KindInfo>,
	familyMember: string | undefined,
): Member {
	if (info.family === "one") {
		if (familyMember !== undefined && familyMember !== info.name) {
			throw invalid("args", `things: ${info.name} has no family member ${familyMember}`);
		}
		// The kind is its one member, at its contract's version; it declares no config, so no fingerprint.
		const { version } = info.contract;
		return {
			name: info.name,
			data: { version, input: info.input },
			declared: { version, fingerprint: "" },
			hooks: undefined,
			registration: NO_MEMBER,
			plugin,
		};
	}
	if (familyMember === undefined) throw invalid("args", `things: ${info.name} is a family: name its family member`);
	const registration = store.familyMembers().get(info.name)?.get(familyMember);
	if (registration === undefined) throw invalid("args", `things: no family member ${familyMember} of ${info.name}`);
	const { data, part } = registration.value;
	// A family's members are declared with its helpers (`family.ts`), whose data has a version and an input; their
	// server part is the family member's hooks with the family's functions.
	return {
		name: familyMember,
		data: data as MemberData,
		declared: declaredOf(registration.value),
		hooks: part as ServerHooks<unknown>,
		registration: registration.value,
		plugin: registration.plugin,
	};
}
