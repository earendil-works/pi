// `thingServer` (target §4): a kind's whole server side in one call. The kind's data goes to `ThingKinds` and its
// hooks to `ThingHooks`, from one host-lifetime contributor object per kind (a facet may serve several kinds: each is
// its own contributor), and its object, one per thing and caller, is served with the one admission (`admitThing`; a
// family's `admitFamilyThing`) and the older versions it serves (`accepts`: its own mappings, and for a kind
// implementing an interface the interface's composed in, `interface-accepts.ts`, checked at the load). The kind writes
// only `implement`, its hooks and its own mappings: no admission, no table of who may. `name` is on every reference,
// served from the admission's value. A family's `implement` also gets the thing's family
// member (its server part bound to the thing, `undefined` while not installed), its config and `writeConfig` (target
// §7, `family-config.ts`).

import {
	type AcceptsTable,
	type Contract,
	type Ctx,
	constant,
	contribute,
	type FacetHost,
	type GrantedName,
	type Implementation,
	invalid,
	type JsonValue,
	type P4Principal,
	type RegistryValue,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { admitFamilyThing, admitThing, type FamilyAdmitted, type ThingAdmitted } from "./admission.ts";
import { AccessHandles, ThingHooks, ThingKinds, ThingsStore } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import {
	type DeclaredMember,
	FamilyMemberRegistries,
	type FamilyMembersTable,
	type MemberPart,
	memberEntry,
} from "./family.ts";
import { bind, type ConfigData, type ConfigOf, readConfig, storeHandle } from "./family-config.ts";
import type { ServerHooks } from "./hooks.ts";
import type { ThingInterface } from "./interface.ts";
import { kindAccepts, type OwnAccepts } from "./interface-accepts.ts";
import type { ThingKind } from "./kind.ts";

/**
 * What `implement` gets: the thing, where the caller holds it, who calls, what they were granted, and `self`; and for a
 * family's thing (whose members supply `S` on the server) its family member and config (target §4, §7).
 */
export type ThingImplementArgs<C extends Contract, S = never> = {
	readonly thing: string;
	readonly workspace: string;
	readonly caller: Caller;
	/** The ticks granted, the ticks those give, and the members they give (Chord's one set, decision 172). */
	readonly granted: ReadonlySet<GrantedName<C>>;
	/**
	 * The thing's family member's server part bound to the thing: the family's functions, each reading the thing's
	 * config at its call; `undefined` while the member is not installed (or the config is newer than its code), and for
	 * a `defineThing` kind.
	 */
	readonly familyMember: S | undefined;
	/**
	 * The thing's config, live (read through its member's `migrate` when older; as stored while it can't be read so);
	 * `{}` for a `defineThing` kind. Opened at its first read: read it in `implement` or a builder.
	 */
	readonly config: Watchable<unknown>;
	/**
	 * Stores `config` as the thing's, checked in the store's write against the member installed then: `unavailable`
	 * while it isn't installed or the stored config is newer than its code (never overwritten), `invalid` when its
	 * schema refuses the value; written at the member's version.
	 */
	writeConfig(config: unknown, ctx: Ctx<P4Principal>): Promise<null>;
	readonly self: Self<P4Principal>;
};

/**
 * A kind's server side: its object's members for one thing and caller (`name` is the things layer's), its hooks, and
 * its own mappings for its older versions (of a kind implementing interface `F`: only what its interface leaves).
 */
export type ThingImplementation<C extends Contract, I, S = never, F = undefined> = ServerHooks<I> & {
	/** The members of one thing for one caller; members a tick gives as builders, run only for a granted caller. */
	readonly implement: (args: ThingImplementArgs<C, S>) => Omit<Implementation<C, Ctx<P4Principal>>, "name">;
	/**
	 * The older versions it still serves, with the mappings Chord requires of each (target §7): its own members changed
	 * since; for a kind implementing an interface, also what the interface's mappings leave to each kind (a removed
	 * method's replacement, a member removed and added again since). The interface's members are optional in the types:
	 * the load refuses a mapping the interface already gives and a gap it leaves, naming the member.
	 */
	readonly accepts?: ThingAccepts<C, F>;
};

/** A kind's own `accepts` (see `ThingImplementation`): Chord's of its contract, its interface's members optional. */
export type ThingAccepts<C extends Contract, F> = [F] extends [undefined]
	? AcceptsTable<C>
	: { readonly [V in keyof AcceptsTable<C>]?: LooseVersion<NonNullable<AcceptsTable<C>[V]>, HistoryNames<F>> };

/** The member names of interface `F` over its whole history. */
type HistoryNames<F> = F extends ThingInterface<infer IC>
	? NonNullable<IC["~shape"]>["history"][number] extends { readonly members: infer M }
		? M extends { readonly state: infer S; readonly methods: infer Me; readonly events: infer E }
			? keyof S | keyof Me | keyof E
			: never
		: never
	: never;

/** A version's mappings `M` with the members `N` optional, a section required only for another member's mapping. */
type LooseVersion<M, N> = {
	readonly [K in keyof M as RequiredBeside<M[K], N> extends true ? K : never]-?: Loose<NonNullable<M[K]>, N>;
} & { readonly [K in keyof M as RequiredBeside<M[K], N> extends true ? never : K]?: Loose<NonNullable<M[K]>, N> };

/** Whether section `S` requires a mapping of a member outside `N`. */
type RequiredBeside<S, N> = [Exclude<RequiredKeys<NonNullable<S>>, N>] extends [never] ? false : true;

/** The required keys of `T`. */
type RequiredKeys<T> = { [K in keyof T]-?: Record<never, never> extends Pick<T, K> ? never : K }[keyof T];

/** `T` with the keys `N` optional. */
type Loose<T, N> = { readonly [K in keyof T as K extends N ? never : K]: T[K] } & {
	readonly [K in keyof T as K extends N ? K : never]?: T[K];
};

/** What a family's members supply on the server (its `"~parts"`), so `implement`'s `familyMember` is typed. */
type ServerParts<S> = { readonly "~parts"?: { readonly server: S } };

/** Serves kind `Kind` on `host`: registers its data and hooks, and serves its object with the one admission. */
export function thingServer<C extends Contract, I, S = never, F = undefined>(
	host: FacetHost<P4Principal>,
	Kind: ThingKind<C, I, F> & ServerParts<S>,
	{ implement, accepts, ...hooks }: ThingImplementation<C, I, S, F>,
): void {
	// Its older versions with their mappings, checked here: a kind whose mappings don't fit fails to load.
	// `ThingAccepts` is Chord's `accepts` shape, its interface's members left optional.
	const served = kindAccepts(Kind.info, accepts as OwnAccepts | undefined);
	contribute(host, `${Kind.name}.kind`, (self) => {
		self.contribute(ThingKinds, Kind.info);
		// The store hands `making` an input checked against `Kind.info.input`: the registry's hooks take any.
		self.contribute(ThingHooks, { kind: Kind.name, ...(hooks as ServerHooks<unknown>) });
	});
	// `C` is generic here: Chord's factory and option types cannot be resolved for it; `ThingImplementation` checks the
	// members against the contract at the call.
	const serve = host.serve as (type: Contract, factory: unknown, options: unknown) => void;
	if (Kind.info.family === "one") {
		const factory = (
			params: ThingParams,
			_principal: P4Principal,
			{ granted, caller, name }: Granted<C, ThingAdmitted>,
			self: Self<P4Principal>,
		) => ({ ...implement({ ...baseOf(params, granted, caller, self), ...ONE_MEMBER }), name: constant(name) });
		serve(Kind.contract, factory, { admit: admitThing(Kind.contract), accepts: served.accepts });
		return;
	}
	const family = Kind.name;
	const factory = (
		params: ThingParams,
		_principal: P4Principal,
		{ granted, caller, name, familyMember, installed }: Granted<C, FamilyAdmitted>,
		self: Self<P4Principal>,
	) => {
		const of = { thing: params.thing, family, familyMember };
		return {
			...implement(familyArgs<C, S>(baseOf(params, granted, caller, self), of, installed)),
			name: constant(name),
		};
	};
	serve(Kind.contract, factory, { admit: admitFamilyThing(Kind.contract), accepts: served.accepts });
}

/** A kind's object's params (`THING_PARAMS`). */
type ThingParams = { readonly workspace: string; readonly thing: string };

/** An admitted value `A` as a factory gets it: `granted` as Chord's set of the contract's names. */
type Granted<C extends Contract, A extends ThingAdmitted> = Omit<A, "granted"> & {
	readonly granted: ReadonlySet<GrantedName<C>>;
};

/** What every kind's `implement` gets besides its member's. */
function baseOf<C extends Contract>(
	{ workspace, thing }: ThingParams,
	granted: ReadonlySet<GrantedName<C>>,
	caller: Caller,
	self: Self<P4Principal>,
): BaseArgs<C> {
	return { thing, workspace, caller, granted, self };
}

/** What a family's `implement` gets of its thing's member (see `ThingImplementArgs`). */
type MemberArgs<S> = Pick<ThingImplementArgs<Contract, S>, "familyMember" | "config" | "writeConfig">;

/** What every kind's `implement` gets besides its member's (see `ThingImplementArgs`). */
type BaseArgs<C extends Contract> = Omit<ThingImplementArgs<C>, keyof MemberArgs<never>>;

/** A `defineThing` kind's: no member, config `{}`, and nothing to write. */
const ONE_MEMBER: MemberArgs<never> = {
	familyMember: undefined,
	config: constant({}),
	writeConfig: async () => {
		throw invalid("args", "things: a kind declared with defineThing has no config");
	},
};

/**
 * A family thing's `implement` args (`of`, its member `installed` now as admitted): `base`, the bound part, the config
 * opened at its first read (one keyed live read per object that reads it: a getter, never spread), and `writeConfig`.
 */
function familyArgs<C extends Contract, S>(
	base: BaseArgs<C>,
	of: ConfigOf,
	installed: boolean,
): ThingImplementArgs<C, S> {
	const { self } = base;
	const members = self.registry(FamilyMemberRegistries.server);
	const handles = self.registry(AccessHandles);
	const configs = { handles, members: () => members.value };
	// The registry may have dropped the member since the admission decided: the next decision re-admits without it.
	const part = installed ? members.value.get(of.family)?.get(of.familyMember)?.value.part : undefined;
	let config: Watchable<unknown> | undefined;
	return {
		...base,
		familyMember: part === undefined ? undefined : bind<S>(part as object, of, configs),
		get config() {
			config ??= liveConfig(self, of, members);
			return config;
		},
		writeConfig: async (config, ctx) =>
			(await storeHandle(handles, ctx)).setConfig({ thing: of.thing, familyMember: of.familyMember, config }, ctx),
	};
}

/** Thing `of.thing`'s config, live: read through its member's `migrate` while installed, else as stored. */
function liveConfig(
	self: Self<P4Principal>,
	of: ConfigOf,
	members: RegistryValue<FamilyMembersTable>,
): Watchable<unknown> {
	// Opened only by a holder that reads the config: its reference to the store with it.
	const row = self.liveQuery(self.get(ThingsStore, {}).configs.one, { thing: of.thing }, { first: 1 });
	return self.derive([row, members], ([{ rows }, table]) => {
		const stored = rows[0];
		if (stored === undefined) return {};
		const entry = table.get(of.family)?.get(of.familyMember)?.value;
		// A family's members are declared with its helpers: their data has a version, a config schema and `migrate`.
		const read = entry === undefined ? undefined : readConfig(stored, entry.data as ConfigData);
		return (read?.kind === "current" ? read.config : stored.config) as JsonValue;
	});
}

/**
 * Contributes family member `member`'s server part (target §7, decision 171): the family's server functions, each with
 * the thing's stored config first, and the member's hooks (its `making` gets its input typed). An object of its own
 * serves it for the host's life (`<family>.<member>.member`, as `thingServer` serves a kind's `<kind>.kind`) and
 * contributes it to the server's shared family-member registry: one plugin serves a member name, a second plugin
 * serving it fails to load (its error naming the member and the plugin serving it), and the first keeps working. A
 * plugin may bring members of several families, one call each.
 */
export function thingFamilyMemberServer<Member extends DeclaredMember>(
	host: FacetHost<P4Principal>,
	member: Member,
	part: MemberPart<Member, "server">,
): void {
	contribute(host, `${member.family}.${member.name}.member`, (self) =>
		self.contribute(FamilyMemberRegistries.server, memberEntry(member, part)),
	);
}
