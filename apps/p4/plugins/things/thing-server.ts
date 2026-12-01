// `thingServer` (target §4): a kind's whole server side in one call. The kind's data goes to `ThingKinds` and its
// hooks to `ThingHooks`, from one host-lifetime contributor object per kind (a facet may serve several kinds: each is
// its own contributor), and its object, one per thing and caller, is served with the one admission (`admitThing`; a
// family's `admitFamilyThing`). The kind writes only `implement` and its hooks: no admission, no table of who may.
// `name` is on every reference, served from the admission's value. A family's `implement` also gets the thing's family
// member (its server part bound to the thing, `undefined` while not installed), its config and `writeConfig` (target
// §7, `family-config.ts`).

import {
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
 * A kind's server side: its object's members for one thing and caller (`name` is the things layer's), and its hooks.
 */
export type ThingImplementation<C extends Contract, I, S = never> = ServerHooks<I> & {
	/** The members of one thing for one caller; members a tick gives as builders, run only for a granted caller. */
	readonly implement: (args: ThingImplementArgs<C, S>) => Omit<Implementation<C, Ctx<P4Principal>>, "name">;
};

/** What a family's members supply on the server (its `"~parts"`), so `implement`'s `familyMember` is typed. */
type ServerParts<S> = { readonly "~parts"?: { readonly server: S } };

/** Serves kind `Kind` on `host`: registers its data and hooks, and serves its object with the one admission. */
export function thingServer<C extends Contract, I, S = never>(
	host: FacetHost<P4Principal>,
	Kind: ThingKind<C, I> & ServerParts<S>,
	{ implement, ...hooks }: ThingImplementation<C, I, S>,
): void {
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
		serve(Kind.contract, factory, { admit: admitThing(Kind.contract) });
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
	serve(Kind.contract, factory, { admit: admitFamilyThing(Kind.contract) });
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
