// The server's family members (target §7): what is installed. The server's shared registry is composed here: every
// contribution's members by family and name, a name taken twice reported (the first by plugin name keeps it), and a
// member whose input brings no config but whose config schema refuses `{}` (the config such a thing is made with)
// reported and left out. `familyMembersOf(self, Kind)` reads a family's installed members for server code: `installed`,
// live JSON rows to follow; `get` and `all`, as the registry has them at each read (rows hold functions, which no
// Chord derive carries): each row with the member's plugin, declaration (version and fingerprint), makers and own
// default ticks, `part(thing)` (the family's interface bound to one thing, its config read at each call) and `server`
// (the part as contributed, the caller passing the config: for calls with no thing yet, a login's sign-in start;
// typed by the member's config when read by the member's token, which finds only a member of its declaration).

import type {
	ComposeContext,
	Contract,
	FacetHost,
	P4Principal,
	RegistryTable,
	Schema,
	Self,
	TableItem,
	Watchable,
} from "@earendil-works/p4/v1";
import { checkValue } from "@earendil-works/p4/v1/server";
import { collectedByKey } from "./collect.ts";
import { AccessHandles } from "./contract.server.ts";
import {
	type DeclaredMember,
	type FamilyMemberEntry,
	type FamilyMemberPart,
	FamilyMemberRegistries,
	type FamilyMembersTable,
	type FamilyParts,
	familyMembersIn,
	type MemberFunctions,
	type MemberPart,
	memberFingerprint,
	memberVersionOf,
	rowData,
} from "./family.ts";
import { bind } from "./family-config.ts";
import type { ServerHooks } from "./hooks.ts";
import type { DefaultTicks, Makers } from "./kind.ts";
import { type MemberView, memberViews } from "./kinds-view.ts";

/**
 * One installed family member of a family whose members supply `S` on the server, as server code reads it: its
 * `server` part typed `Server` (by name: the config `unknown`, the caller passing one the member's schema accepts; by
 * the member's token: its own config).
 */
export type FamilyMemberRow<S, Server = MemberFunctions<S, unknown>> = {
	readonly familyMember: string;
	/** The plugin that contributed it (the server's winner). */
	readonly plugin: string;
	/** Its declaration: its version, and its fingerprint (`memberFingerprint`). */
	readonly version: number;
	readonly fingerprint: string;
	readonly makers: Makers;
	/** Its own default ticks (a workspace family member's), when it declares them. */
	readonly defaultTicks?: DefaultTicks;
	/** The family's interface bound to `thing` (of this member): each call reads its config (target §7). */
	part(thing: string): S;
	/**
	 * Its server part as contributed, typed as the family's functions only: each takes the config first, which the
	 * caller passes. Its lifecycle hooks (`making`, `deleted`, ...) are the store's to call, not a reader's.
	 */
	readonly server: Server;
};

/** Serves the server's shared family-member registry (the things plugin's server facet). */
export function serveFamilyMembers(host: FacetHost<P4Principal>): void {
	host.serve(FamilyMemberRegistries.server, { compose: composeFamilyMembers });
}

/** The server registry's value (see the file's head). */
function composeFamilyMembers(
	table: RegistryTable<readonly FamilyMemberEntry[]>,
	{ report }: ComposeContext,
): FamilyMembersTable {
	const byKey = collectedByKey(table, (entry) => `${entry.family}/${entry.familyMember}`, report);
	const families = new Map<string, Map<string, TableItem<FamilyMemberEntry>>>();
	for (const item of byKey.values()) {
		const refused = configRefused(item.value.data);
		if (refused !== undefined) {
			report({ message: `${item.value.familyMember} is not installed: ${refused}`, plugins: [item.plugin] });
			continue;
		}
		const family = families.get(item.value.family) ?? new Map<string, TableItem<FamilyMemberEntry>>();
		families.set(item.value.family, family.set(item.value.familyMember, item));
	}
	return families;
}

/**
 * Why a member's things couldn't be made with the config `{}` they get when its input brings none (`undefined`: they
 * can, or it brings one, or it declares no config). Server code only: `checkValue` is the server's.
 */
function configRefused(data: unknown): string | undefined {
	// A family's members are declared with its helpers: a `defineThingFamily` member's data has a config schema and an
	// input (an object schema); a workspace member's has no config.
	const { config, input } = data as {
		readonly config?: Schema;
		readonly input: { readonly properties?: Readonly<Record<string, Schema>> };
	};
	if (config === undefined || input.properties?.config !== undefined) return undefined;
	return checkValue(config, {});
}

/** A family's installed members on the server (the file's head). */
export type FamilyMembers<S, F extends string = string> = {
	/**
	 * The installed members, live: one JSON row each (no part: a part is read at each use, through `get`). What a
	 * consumer follows to start and stop its work per member (`self.on(members.installed, ...)`).
	 */
	readonly installed: Watchable<readonly MemberView[]>;
	/** Installed member `familyMember`'s row now; `undefined` while no plugin installs it. */
	get(familyMember: string): FamilyMemberRow<S> | undefined;
	/**
	 * Member `Member`'s row now, its `server` typed by the member's config; `undefined` unless the member installed
	 * now is that member of this family with the token's declaration (version and fingerprint: another version's, or
	 * another plugin's declared otherwise, never takes the token's types). For a union of tokens, a union of their rows:
	 * a config only one of them takes is refused until the token is narrowed.
	 */
	get<Member extends DeclaredMember & { readonly family: F }>(member: Member): TokenRow<S, Member> | undefined;
	/** Every installed member's row now, in the registry's order. */
	all(): FamilyMemberRow<S>[];
};

/**
 * Family `Kind`'s installed members on the server (the file's head); `self.get` and `self.registry`, so in a factory.
 * A row's parts are read at each use, never kept (Chord's rule for a registry's entries): after a reload of the
 * member's plugin the next `get` reads the new part.
 */
export function familyMembersOf<K extends FamilyOf>(
	self: Self<P4Principal>,
	Kind: K,
): FamilyMembers<ServerOf<K>, K["contract"]["name"]> {
	const members = self.registry(FamilyMemberRegistries.server);
	const configs = { handles: self.registry(AccessHandles), members: () => members.value };
	const row = (name: string, { plugin, value }: TableItem<FamilyMemberEntry>): FamilyMemberRow<ServerOf<K>> => ({
		familyMember: name,
		plugin,
		fingerprint: memberFingerprint(value.data),
		...rowData(value.data),
		part: (thing) =>
			bind<ServerOf<K>>(value.part as object, { family: Kind.name, familyMember: name, thing }, configs),
		// The family's members are declared with its helpers: their server part is the family's `FamilyMemberPart`.
		server: value.part as FamilyMemberPart<ServerOf<K>, unknown>,
	});
	const get = (wanted: string | DeclaredMember) => {
		const name = typeof wanted === "string" ? wanted : wanted.name;
		const item = familyMembersIn(members.value, Kind).get(name);
		if (item === undefined) return undefined;
		// By token: only that member of this family with the token's declaration (another's never takes its types).
		if (typeof wanted !== "string" && !isInstalledAs(wanted, Kind.name, item.value)) return undefined;
		return row(name, item);
	};
	return {
		installed: self.derive([members], ([table]) => memberViews(familyMembersIn(table, Kind))),
		// The overloads type a token's row by its member; one lookup serves both.
		get: get as FamilyMembers<ServerOf<K>, K["contract"]["name"]>["get"],
		all: () => [...familyMembersIn(members.value, Kind)].map(([name, item]) => row(name, item)),
	};
}

/**
 * Whether `entry` (a member installed in family `family`) is the member token `member` declares: that family's, its
 * declaration the same (version and fingerprint; its name found it).
 */
function isInstalledAs(member: DeclaredMember, family: string, entry: FamilyMemberEntry): boolean {
	return (
		member.family === family &&
		memberVersionOf(entry) === rowData(member.data).version &&
		memberFingerprint(entry.data) === memberFingerprint(member.data)
	);
}

/** The row `get` answers for token `Member`: its `server` typed by its config; for a union of tokens, one per token. */
type TokenRow<S, Member> = Member extends unknown
	? FamilyMemberRow<S, FunctionsOf<MemberPart<Member, "server">>>
	: never;

/** A member's server part without the lifecycle hooks: those are the store's to call (`making`, `deleted`, ...). */
type FunctionsOf<Part> = Omit<Part, keyof ServerHooks<unknown>>;

/** A family as `familyMembersOf` takes it: its name, its contract (whose name types its members' tokens) and parts. */
type FamilyOf = { readonly name: string; readonly contract: Contract; readonly "~parts"?: FamilyParts };

/** What family `K`'s members supply on the server (its `"~parts"`). */
type ServerOf<K> = K extends { readonly "~parts"?: infer P extends FamilyParts } ? P["server"] : never;
