// `thingServer` (target §4): a kind's whole server side in one call; `workspaceServer` the same for a workspace kind.
// Each kind contributes through one host-lifetime object `<kind>.kind`: Chord refuses a second serve of a name at load,
// so one plugin serves a kind, and no kind, workspace kind or interface shares a name. The kind writes no admission:
// its object is served with the one admission (`admitThing`). Its thing values are retired with the thing after the
// kind's own `deleted`. `name` is read live and never admitted, so a rename re-admits nobody. Every method runs
// counted under its thing and workspace, and so does an older holder's replacement of a removed method until it
// settles, so a thing's retirement runs again after the calls beside it (target §22).

import {
	type AcceptsTable,
	type Contract,
	type Ctx,
	contribute,
	type FacetHost,
	type GrantedName,
	type Implementation,
	memberNames,
	type NativeWatchable,
	type PiRoamPrincipal,
	type Schema,
	type Self,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { admitThing, type ThingAdmitted, thingName } from "./admission.ts";
import { type RunningCalls, ThingCalls } from "./calls.ts";
import { KindHooks, type RegisteredKind, ThingKinds, WorkspaceKinds } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import type { LooseVersion } from "./declaration.ts";
import type { RegisteredHooks, ServerHooks, WorkspaceHooks } from "./hooks.ts";
import type { ThingInterface } from "./interface.ts";
import { kindAccepts, type OwnAccepts, servedOf, type VersionMappings } from "./interface-accepts.ts";
import type { IdOf, ThingKind } from "./kind.ts";
import { kindFactsOf } from "./kind-facts.ts";
import { PolicyPush } from "./policy-push.ts";
import { type RestoreGate, ThingRestores } from "./restores.ts";
import { deletedWithTexts, serveThingText, type TextOf } from "./thing-text.ts";
import { deletedWithValues, serveThingValue, type ValueOf } from "./thing-value.ts";
import type { WorkspaceKind } from "./workspace.ts";

/** What `implement` gets: the thing, where the caller holds it, who calls, what they were granted, and `self`. */
export type ThingImplementArgs<C extends Contract, T extends ThingId = ThingId> = {
	readonly thing: T;
	readonly workspace: WorkspaceId;
	readonly caller: Caller;
	/** The ticks granted, the ticks those give, and the members they give (Chord's one set). */
	readonly granted: ReadonlySet<GrantedName<C>>;
	readonly self: Self<PiRoamPrincipal>;
};

/**
 * A kind's server side: its object's members for one thing and caller (`name` is the things layer's), its hooks, and
 * its own mappings for its older versions (of a kind implementing interface `F`: only what its interface leaves).
 */
export type ThingImplementation<
	C extends Contract,
	I,
	F = undefined,
	P = undefined,
	V extends Record<string, Schema> = Record<string, never>,
> = ServerHooks<I, KindId<C, F>, P, V> & {
	/** The members of one thing for one caller; members a tick gives as builders, run only for a granted caller. */
	readonly implement: (
		args: ThingImplementArgs<C, KindId<C, F>>,
	) => Omit<Implementation<C, Ctx<PiRoamPrincipal>>, "name">;
	/**
	 * Its values (`<plugin>Plugin.thingValue` of this kind, target §4 "A value per thing"): each owner served here, and
	 * a thing's value retired with it, after the kind's own `deleted`.
	 */
	// `NoInfer`: the kind is inferred from `Kind`, so a value of another kind is the error, not the kind.
	readonly values?: readonly ValueOf<{ readonly contract: NoInfer<C>; readonly "~interface"?: NoInfer<F> }>[];
	/**
	 * Its shared texts (`<plugin>Plugin.textServer` of this kind, target §4 "A text per thing"): each owner and store
	 * served here, and a thing's text retired with it, after the kind's own `deleted` and its values.
	 */
	readonly texts?: readonly TextOf<{ readonly contract: NoInfer<C> }>[];
	/**
	 * The older versions it still serves, with the mappings Chord requires of each (target §7): its own members changed
	 * since; for a kind implementing an interface, also what the interface's mappings leave to each kind (a removed
	 * method's replacement, a member removed and added again since). The interface's members are optional in the types:
	 * the load refuses a mapping the interface already gives and a gap it leaves, naming the member.
	 */
	readonly accepts?: ThingAccepts<C, F>;
};

/** The id of a thing of the kind of contract `C` implementing `F` (`IdOf` of that kind). */
type KindId<C extends Contract, F> = IdOf<{ readonly contract: C; readonly "~interface"?: F }>;

/** A kind's own `accepts` (see `ThingImplementation`): Chord's of its contract, its interface's members optional. */
export type ThingAccepts<C extends Contract, F> = [F] extends [undefined]
	? AcceptsTable<C>
	: { readonly [V in keyof AcceptsTable<C>]?: LooseVersion<NonNullable<AcceptsTable<C>[V]>, HistoryNames<F>> };

/** The member names of interface `F` over its whole history (each version's, removed ones too). */
type HistoryNames<F> = F extends ThingInterface<infer IC>
	? NamesOf<NonNullable<IC["~shape"]>["history"][number]>
	: never;

/** The member names of history step `H` (distributed over a union of steps: every step's names). */
type NamesOf<H> = H extends {
	readonly members: { readonly state: infer S; readonly methods: infer Me; readonly events?: infer E };
}
	? keyof S | keyof Me | keyof NonNullable<E>
	: never;

/** Serves kind `Kind` on `host`: registers its data and hooks, and serves its object with the one admission. */
export function thingServer<
	C extends Contract,
	I,
	F = undefined,
	P = undefined,
	V extends Record<string, Schema> = Record<string, never>,
>(
	host: FacetHost<PiRoamPrincipal>,
	Kind: ThingKind<C, I, F>,
	{ implement, accepts, values = [], texts = [], ...hooks }: ThingImplementation<C, I, F, P, V>,
): void {
	// Its older versions with their mappings, checked here: a kind whose mappings don't fit fails to load.
	// `ThingAccepts` is Chord's `accepts` shape, its interface's members left optional.
	const served = kindAccepts(Kind.info, accepts as OwnAccepts | undefined);
	// The versions it binds, for holders through its interface to select from (`thing-as.ts`).
	const registered: RegisteredKind = {
		...Kind.info,
		served: servedOf(served.bindable),
		policy: kindFactsOf(Kind.info, hooks.policy),
	};
	const owners = values.map((value) => value["~owner"]);
	for (const owner of owners) {
		// Declaration policy: a value is served only with its own kind, whose `deleted` retires it.
		if (owner.kind !== Kind.name) throw new Error(`${Kind.name}: thing value ${owner.name} is of kind ${owner.kind}`);
		serveThingValue(host, owner);
	}
	const textOwners = texts.map((text) => text["~owner"]);
	for (const owner of textOwners) {
		// Declaration policy: a text is served only with its own kind, whose `deleted` retires it.
		if (owner.kind !== Kind.name) throw new Error(`${Kind.name}: text ${owner.name} is of kind ${owner.kind}`);
		serveThingText(host, owner);
	}
	// The process's running calls (`calls.ts`), as this kind's contributor object declares them: once per kind and load,
	// not once per thing object (a registry read in each object's factory would cost about 780 bytes per held object).
	// Sound because the contributor reloads with the kind's plugin: a load's thing objects use its own contributor's
	// reference, which never outlives them. Read as each call starts, not when a thing object is made: a call reaches
	// a live object, long after the contributor, a host-lifetime object started at the load, ran its factory.
	let counts: NativeWatchable<RunningCalls> | undefined;
	const runningCalls = () => counts!.value;
	// The process's restore gate, read the same way: a method of another kind is refused while a restore runs.
	let restores: NativeWatchable<RestoreGate> | undefined;
	/**
	 * The running calls a method of the kind runs counted in, once the restore gate let it: the one entry of every
	 * method of the object, a current one and an older holder's replacement of a removed one alike.
	 */
	const admittedCalls = () => {
		restores!.value.refuseCall(Kind.name);
		return runningCalls();
	};
	contribute(host, `${Kind.name}.kind`, (self) => {
		counts = self.registry(ThingCalls);
		restores = self.registry(ThingRestores);
		self.contribute(ThingKinds, registered);
		// The store hands `making` an input checked against `Kind.info.input`: the registry's hooks take any.
		const { making, deleted, ...rest } = hooks as ServerHooks<unknown, ThingId, unknown>;
		self.contribute(KindHooks, {
			kind: Kind.name,
			...(rest as RegisteredHooks),
			makingThing: making,
			deleted: deletedWithTexts(owners.length === 0 ? deleted : deletedWithValues(deleted, owners), textOwners),
		});
	});
	// A seeded kind taking values from the files: its pusher, held while the kind's plugin is loaded (`policy-push.ts`),
	// by an object of its own: the pusher waits for the things store, which the kind's registration mustn't.
	if (hooks.policy?.value !== undefined)
		contribute(host, `${Kind.name}.push`, (self) => {
			self.get(PolicyPush, { kind: Kind.name });
		});
	// Every method of the object runs counted (target §22): its methods' names, read once per kind; an older holder's
	// replacement of a removed method too, as the call it stands for.
	const { methods } = memberNames(Kind.contract);
	const replaced = countedReplacements(served.accepts);
	// The admission lets a caller in only on a thing of this kind: its id is one of the kind's things'.
	const factory = (
		{ workspace, thing }: ThingParams,
		principal: PiRoamPrincipal,
		{ granted, caller }: Granted<C, ThingAdmitted>,
		self: Self<PiRoamPrincipal>,
	) => {
		// The members as the kind wrote them (any shape Chord accepts), its methods replaced by counted ones, and `name`
		// (one live watchable per object attempt: the replacements key their objects by it).
		const members: Record<string, unknown> = {
			...implement({ thing: thing as KindId<C, F>, workspace, caller, granted, self }),
			name: thingName({ workspace, thing }, principal, self),
		};
		for (const method of methods) {
			const own = members[method];
			// A plugin's value at its trust boundary: only a function is counted; anything else (a method absent for a
			// caller no granted tick gives it, a malformed value) is left to Chord's check of the members.
			if (typeof own === "function")
				members[method] = (first: unknown, second: unknown) =>
					admittedCalls().run(thing, workspace, own as Method, first, second);
		}
		// Every replacement gets the object's `name` in its `current`: what tells it whose call it counts as.
		replaced.objects?.set(members.name as object, { thing, workspace, calls: admittedCalls });
		return members;
	};
	// `C` is generic here: Chord's factory and option types cannot be resolved for it; `ThingImplementation` checks the
	// members against the contract at the call.
	const serve = host.serve as (type: Contract, factory: unknown, options: unknown) => void;
	serve(Kind.contract, factory, { admit: admitThing(Kind.contract), accepts: replaced.accepts });
}

/**
 * Where an object's calls count: its thing, the workspace it is held in, and the process's running calls (read now,
 * once the restore gate let the call).
 */
type Counted = {
	readonly thing: ThingId;
	readonly workspace: WorkspaceId;
	readonly calls: () => RunningCalls;
};

/**
 * `accepts` with every replacement of a removed method counted from its entry until it settles, as a call of the object
 * it runs on, found by that object's `name` (in `objects`, set by the factory; `undefined` when the kind has no
 * replacement, so its objects record nothing). A replacement awaiting several current methods is one call: a write
 * between them can't land after the cleanup.
 */
function countedReplacements(accepts: Readonly<Record<number, VersionMappings>>): {
	readonly accepts: Readonly<Record<number, VersionMappings>>;
	readonly objects: WeakMap<object, Counted> | undefined;
} {
	const objects = new WeakMap<object, Counted>();
	let any = false;
	const counted =
		(call: Replacement["call"]): Replacement["call"] =>
		(args, ctx, current) => {
			// Set by the factory for every object of the kind: `current.name` is the object's own watchable.
			const at = objects.get(current.name)!;
			return at.calls().run(at.thing, at.workspace, (old, context) => call(old, context, current), args, ctx);
		};
	const mapped = Object.fromEntries(
		Object.entries(accepts).map(([version, mappings]) => {
			if (mappings.methods === undefined) return [version, mappings];
			const methods = Object.fromEntries(
				Object.entries(mappings.methods).map(([member, mapping]) => {
					if (!isReplacement(mapping)) return [member, mapping];
					any = true;
					return [member, { ...mapping, call: counted(mapping.call) }];
				}),
			);
			return [version, { ...mappings, methods }];
		}),
	);
	return { accepts: mapped, objects: any ? objects : undefined };
}

/** A removed method's replacement as Chord calls it: the old arguments, the call's context, the object's members. */
type Replacement = {
	readonly call: (args: unknown, ctx: unknown, current: { readonly name: object }) => Promise<unknown>;
};

/**
 * Whether a method's mapping is a replacement (`{ call }`), not an argument and result mapping or `"refuse"`: the
 * kind's declaration, which Chord's types check per contract but this generic table holds untyped.
 */
function isReplacement(mapping: unknown): mapping is Replacement {
	return typeof mapping === "object" && mapping !== null && typeof (mapping as { call?: unknown }).call === "function";
}

/**
 * Serves workspace kind `Kind` on `host` (target §8): its data in `WorkspaceKinds` and its hooks in `KindHooks`, from
 * an object of its own, `<kind>.kind` (one plugin serves a name); its `making` gets the new workspace and its parent,
 * and may answer the things it is made with, private creation and requirements; its `made` runs after the commit.
 */
export function workspaceServer<I>(
	host: FacetHost<PiRoamPrincipal>,
	Kind: WorkspaceKind<I>,
	hooks: WorkspaceHooks<I>,
): void {
	contribute(host, `${Kind.name}.kind`, (self) => {
		self.contribute(WorkspaceKinds, Kind.info);
		// The store hands `making` an input checked against the kind's `input`: the registry's hooks take any.
		const { making, ...rest } = hooks as WorkspaceHooks<unknown>;
		self.contribute(KindHooks, { kind: Kind.name, ...(rest as RegisteredHooks), makingWorkspace: making });
	});
}

/** A method of a kind's object as Chord calls it: with its arguments and a context, or with a context alone. */
type Method = (first: unknown, second: unknown) => Promise<unknown>;

/** A kind's object's params (`THING_PARAMS`). */
type ThingParams = { readonly workspace: WorkspaceId; readonly thing: ThingId };

/** An admitted value `A` as a factory gets it: `granted` as Chord's set of the contract's names. */
type Granted<C extends Contract, A extends ThingAdmitted> = Omit<A, "granted"> & {
	readonly granted: ReadonlySet<GrantedName<C>>;
};
