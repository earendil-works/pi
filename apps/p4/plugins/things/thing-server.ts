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
	type FacetSelf,
	type GrantedName,
	type Implementation,
	invalid,
	type JsonValue,
	type P4Principal,
	type Reference,
	type RegistryValue,
	type Self,
	type Watchable,
} from "@earendil-works/p4/v1";
import { admitFamilyThing, admitThing, type FamilyAdmitted, type ThingAdmitted } from "./admission.ts";
import { ThingHooks, ThingKinds, ThingsStore } from "./contract.server.ts";
import type { Caller } from "./contract.ts";
import {
	contributeMember,
	type DeclaredMember,
	FamilyMemberRegistries,
	type FamilyMembersTable,
	type MemberPart,
} from "./family.ts";
import { bind, type ConfigData, type ConfigOf, readConfig, writeConfig } from "./family-config.ts";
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
	/** Checks `config` against the installed member's schema and stores it (`unavailable` while not installed). */
	writeConfig(config: unknown, ctx: Ctx<P4Principal>): Promise<null>;
	readonly self: Self<P4Principal>;
};

/** A kind's server side: its object's members for one thing and caller (`name` is the things layer's), and its hooks. */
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
	const family = Kind.info.family === "many";
	const factory = (
		{ workspace, thing }: { readonly workspace: string; readonly thing: string },
		_principal: P4Principal,
		admitted: Omit<ThingAdmitted, "granted"> &
			Partial<Pick<FamilyAdmitted, "familyMember" | "installed">> & {
				readonly granted: ReadonlySet<GrantedName<C>>;
			},
		self: Self<P4Principal>,
	) => {
		const { granted, caller, name } = admitted;
		const base = { thing, workspace, caller, granted, self };
		// A family's admission (`admitFamilyThing`) admits with the thing's family member and whether it is installed.
		const args = family
			? familyArgs<C, S>(
					base,
					{ thing, family: Kind.name, familyMember: admitted.familyMember! },
					admitted.installed!,
				)
			: { ...base, ...ONE_MEMBER };
		return { ...implement(args), name: constant(name) };
	};
	// `C` is generic here: Chord's factory and option types cannot be resolved for it; `ThingImplementation` checks the
	// members against the contract at the call.
	(host.serve as (type: Contract, factory: unknown, options: unknown) => void)(Kind.contract, factory, {
		admit: family ? admitFamilyThing(Kind.contract) : admitThing(Kind.contract),
	});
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
	const configs = { store: self.get(ThingsStore, {}), members: () => members.value };
	// The registry may have dropped the member since the admission decided: the next decision re-admits without it.
	const part = installed ? members.value.get(of.family)?.get(of.familyMember)?.value.part : undefined;
	let config: Watchable<unknown> | undefined;
	return {
		...base,
		familyMember: part === undefined ? undefined : bind<S>(part as object, of, configs),
		get config() {
			config ??= liveConfig(self, of, configs.store, members);
			return config;
		},
		writeConfig: (value, ctx) => writeConfig(value, of, configs, ctx),
	};
}

/** Thing `of.thing`'s config, live: read through its member's `migrate` while installed, else as stored. */
function liveConfig(
	self: Self<P4Principal>,
	of: ConfigOf,
	store: Reference<typeof ThingsStore>,
	members: RegistryValue<FamilyMembersTable>,
): Watchable<unknown> {
	const row = self.liveQuery(store.configs.one, { thing: of.thing }, { first: 1 });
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
 * the thing's stored config first, and the member's hooks (its `making` gets its input typed). Every call of a facet's
 * setup goes into its one contribution to the server's shared family-member registry, so a plugin may bring members of
 * several families.
 */
export function thingFamilyMemberServer<Member extends DeclaredMember>(
	self: FacetSelf,
	member: Member,
	part: MemberPart<Member, "server">,
): void {
	contributeMember(self, "server", member, part);
}
