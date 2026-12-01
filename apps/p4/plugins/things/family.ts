// Families (target §7; decisions 117, 150, 171): one kind whose implementations, its family
// members, come from plugins. `defineThingFamily` declares the kind as `defineThing` does, with the types of what a
// family member supplies on each host (`familyMemberParts`); `Family.familyMember(name, ...)` declares a family
// member (data only). Family members live in three shared registries the things plugin serves, one per host
// (`things.family-members.server`, `.worker`, `.page`), each a map by family and member name. A facet contributes a
// member's part on its host with `thingFamilyMemberServer` (an object of its own per member: one plugin serves a member
// name), `thingFamilyMemberHarness` or `thingFamilyMemberPage` (`contributeMember` here, through the setup-scoped
// collector: one contribution per facet and registry, any number of members and families). A member's declaration is
// checked here (its input's `config` field is its config schema; `migrate` after version 1), and so are a family's
// server functions (they answer a promise and take a context last: the things layer binds them to a thing's config).
// The server's registry (what is installed) is composed by `family-members.ts`, a worker's and a page's here (every
// plugin's part kept: they follow the server, `family-parts.ts`); a thing's config is `family-config.ts`'s. Data only:
// contract files import it.
//
// Import order: `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/p4/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things plugin's own tests import `/v1` first (testing.md).

import {
	type ComposeContext,
	type Context,
	type Contract,
	defineRegistry,
	type FacetHost,
	type FacetSelf,
	local,
	type P4Principal,
	type Registry,
	type RegistryTable,
	type Schema,
	type Static,
	type TableItem,
	type TickName,
} from "@earendil-works/p4/v1";
import { collect } from "./collect.ts";
import { checkName } from "./contract.ts";
import type { MakeProps, Making, ServerHooks } from "./hooks.ts";
import {
	type ChordTicks,
	type Declaration,
	type DefaultTicks,
	declareKind,
	type EditorOf,
	type Edits,
	type Events,
	type KeepsName,
	type KindData,
	type Makers,
	type Methods,
	type Next,
	type States,
	type ThingContract,
	type ThingKind,
} from "./kind.ts";
import type { DeclareWorkspaceMember } from "./workspace.ts";

/** What a family member supplies on each host, as the family declares it (types only). */
export type FamilyParts = { readonly server: object; readonly worker: object; readonly page: object };

/**
 * A family's server functions as the things layer binds them to a thing (target §7): each answers a promise and takes
 * a context last (`connect(thing, ctx)`, `models(credential, ctx)`), which reads the thing's config at the call. A
 * function of another shape becomes `never`, so a family declaring one fails to compile.
 */
export type ServerFunctions<S> = {
	readonly [K in keyof S]: S[K] extends (...args: infer A) => Promise<unknown>
		? A extends readonly [...unknown[], Context]
			? S[K]
			: never
		: never;
};

/** The type marker of a family's parts: `familyMemberParts<{ server: ...; worker: ...; page: ... }>()`. */
export type FamilyMemberParts<P extends FamilyParts> = { readonly "~parts"?: P };

/** Declares the types of what a family's members supply on each host (no value at runtime beyond the marker). */
export function familyMemberParts<P extends FamilyParts>(): FamilyMemberParts<P> {
	return {};
}

/** The hosts a family member has parts on. */
export type FamilyHost = keyof FamilyParts;

/**
 * A family member's server part as its plugin writes it: the family's server functions, each with the stored config
 * (typed by the member's schema) as its first argument, and `thingServer`'s hooks (the family's run first), whose
 * `making` gets `M` (the member's input typed; a workspace member's: `WorkspaceMaking`).
 */
export type FamilyMemberPart<S, Config, M = Making<unknown>> = {
	readonly [K in keyof S]: S[K] extends (...args: infer A) => infer R ? (config: Config, ...args: A) => R : S[K];
} & ServerHooks<unknown, M>;

/** A page part with its `Make` typed by the family member's input (`MakeProps<Input>`, target §7). */
export type PagePart<P, Input> = Omit<P, "Make"> &
	("Make" extends keyof P ? { readonly Make?: MakeOf<Input> } : unknown);

/** A make step component of a family member's input (React's `ComponentType`, as a function of its props). */
type MakeOf<Input> = (props: MakeProps<Input>) => unknown;

/** One family member's part on one host, as the shared registries hold it. */
export type FamilyMemberEntry<Part = unknown> = {
	readonly family: string;
	readonly familyMember: string;
	/** The family member's declared data (its version, makers; a workspace family member's leaf, defaults, ...). */
	readonly data: unknown;
	readonly part: Part;
};

/**
 * The server's family members of every family (what is installed, target §7): by family, then by family member, each
 * served by one plugin (`family-members.ts` composes it).
 */
export type FamilyMembersTable = ReadonlyMap<string, ReadonlyMap<string, TableItem<FamilyMemberEntry>>>;

/**
 * A worker's or page's family members of every family: by family, by family member, then by plugin. Every plugin's part
 * is kept: which one a host uses is the server's winner's (workers and pages follow the server, `family-parts.ts`).
 */
export type FamilyPartsTable = ReadonlyMap<string, ReadonlyMap<string, ReadonlyMap<string, FamilyMemberEntry>>>;

/**
 * The shared registries, one per host (decision 171): on a worker or page each facet contributes every family member
 * it brings, once (an array); on the server each member is an object's contribution of its own (one plugin serves a
 * member name, `thingFamilyMemberServer`).
 */
export const FamilyMemberRegistries: {
	readonly server: Registry<FamilyMemberEntry, FamilyMembersTable>;
	readonly worker: Registry<readonly FamilyMemberEntry[], FamilyPartsTable>;
	readonly page: Registry<readonly FamilyMemberEntry[], FamilyPartsTable>;
} = {
	server: defineRegistry("things.family-members.server", { version: 1 }),
	worker: defineRegistry("things.family-members.worker", { version: 1 }),
	page: defineRegistry("things.family-members.page", { version: 1 }),
};

/**
 * Serves the worker's or page's shared family-member registry (the things plugin's facet there): every plugin's part
 * per member kept; the server reports duplicates. One facet's second part of a member is reported (its first kept).
 */
export function serveFamilyParts(host: FacetHost<P4Principal>, on: "worker" | "page"): void {
	host.serve(FamilyMemberRegistries[on], { compose: composeFamilyParts });
}

/** A worker's or page's registry value: every contribution's family members by family, member and plugin. */
function composeFamilyParts(
	table: RegistryTable<readonly FamilyMemberEntry[]>,
	{ report }: ComposeContext,
): FamilyPartsTable {
	const families = new Map<string, Map<string, Map<string, FamilyMemberEntry>>>();
	for (const { value, plugin } of table) {
		for (const entry of value) {
			const family = families.get(entry.family) ?? new Map<string, Map<string, FamilyMemberEntry>>();
			families.set(entry.family, family);
			const byPlugin = family.get(entry.familyMember) ?? new Map<string, FamilyMemberEntry>();
			family.set(entry.familyMember, byPlugin);
			if (byPlugin.has(plugin)) {
				report({
					message: `"${entry.family}/${entry.familyMember}" is contributed twice`,
					plugins: [plugin, plugin],
				});
				continue;
			}
			byPlugin.set(plugin, entry);
		}
	}
	return families;
}

/**
 * Contributes family member `member`'s `part` on a worker or page, through the facet's one contribution to that host's
 * shared registry (decision 171): `thingFamilyMemberHarness`'s and `thingFamilyMemberPage`'s work (the server's member
 * is an object of its own: `thingFamilyMemberServer`).
 */
export function contributeMember(
	self: FacetSelf,
	host: "worker" | "page",
	member: DeclaredMember,
	part: unknown,
): void {
	collect(self, FamilyMemberRegistries[host], [memberEntry(member, part)]);
}

/** Family member `member`'s entry in a shared registry, with its `part` on that registry's host. */
export function memberEntry(member: DeclaredMember, part: unknown): FamilyMemberEntry {
	return { family: member.family, familyMember: member.name, data: member.data, part };
}

/**
 * A member's declaration as a thing records it (target §7): its version, and its config schema's fingerprint
 * (`memberFingerprint`). A member's identity is its name with these two: two plugins declaring a name at one version
 * with other config schemas declare two members.
 */
export type Declared = { readonly version: number; readonly fingerprint: string };

/** What a member's declaration says that a listing of members shows: its version, makers and own default ticks. */
export type RowData = { readonly version: number; readonly makers: Makers; readonly defaultTicks?: DefaultTicks };

/**
 * A member's data as a listing of members shows it: its version, makers and own default ticks (when it declares them).
 */
export function rowData(data: unknown): RowData {
	// A family's members are declared with its helpers: their data has a version and makers, a workspace member's
	// default ticks too.
	const { version, makers, defaultTicks } = data as RowData;
	return defaultTicks === undefined ? { version, makers } : { version, makers, defaultTicks };
}

/** The version of the family member `entry` is a part of (its declaration's: every member declares one). */
export function memberVersionOf(entry: FamilyMemberEntry): number {
	return (entry.data as RowData).version;
}

/** The declaration of the family member `entry` is a part of: its version and fingerprint. */
export function declaredOf(entry: FamilyMemberEntry): Declared {
	return { version: memberVersionOf(entry), fingerprint: memberFingerprint(entry.data) };
}

/** Each member declaration's fingerprint, computed once (a declaration is data a module made once). */
const FINGERPRINTS = new WeakMap<object, string>();

/**
 * The fingerprint of a member's declaration `data`: Chord's normal-form hash of its config schema, as a local contract
 * with that one state member has it (names, titles and descriptions aside): what decides whether its code reads a
 * stored config. Equal schemas give equal fingerprints, from any plugin or module. `""` for a member without a config
 * (a workspace member, a `defineThing` kind): nothing stored for it to read, so nothing to tell apart. Its make input
 * is no part of it: a stale input is refused by the server's own check of it.
 */
export function memberFingerprint(data: unknown): string {
	// A family's members are declared with its helpers: their data is an object, with a config schema for a
	// `defineThingFamily` member.
	const declared = data as { readonly config?: Schema };
	if (declared.config === undefined) return "";
	let fingerprint = FINGERPRINTS.get(declared);
	if (fingerprint === undefined) {
		const members = { config: declared.config };
		fingerprint = local("things.member-config", { version: 1, params: {}, members }).fingerprint;
		FINGERPRINTS.set(declared, fingerprint);
	}
	return fingerprint;
}

/**
 * How a thing written under declaration `written` reads under the installed `installed` (target §7): `current` (the
 * same declaration), `older` (an older version: read through `migrate`), or `other` (a newer version, or this version
 * declared otherwise): the thing counts as not installed, its row and config kept.
 */
export function fitOf(written: Declared, installed: Declared): "current" | "older" | "other" {
	if (written.version < installed.version) return "older";
	return written.version === installed.version && written.fingerprint === installed.fingerprint ? "current" : "other";
}

/** The family members of family `family` in `table` (the server's shared registry's value), by name. */
export function familyMembersIn(
	table: FamilyMembersTable,
	family: { readonly name: string },
): ReadonlyMap<string, TableItem<FamilyMemberEntry>> {
	return table.get(family.name) ?? NONE;
}

const NONE: ReadonlyMap<string, TableItem<FamilyMemberEntry>> = new Map();

/**
 * A family member as family `F` declares it (target §7): data only. Its part on each host (`"~parts"`, types only) is
 * what that host's helper takes: on the server the family's functions with the stored config first and the hooks, whose
 * `making` gets `M` (`Making` of its input, a workspace member's `WorkspaceMaking`); on the page `Make` typed by its
 * input.
 */
export type FamilyMember<P extends FamilyParts, Data, Config, Input, M = Making<Input>, F extends string = string> = {
	readonly family: F;
	readonly name: string;
	readonly data: Data;
	/** Type only: what the member supplies on each host. */
	readonly "~parts"?: {
		readonly server: FamilyMemberPart<P["server"], Config, M>;
		readonly worker: P["worker"];
		readonly page: PagePart<P["page"], Input>;
	};
	/** Type only: the input's type. */
	readonly "~input"?: Input;
};

/** A family member as the host helpers take it: its family, name and declared data (its parts' types ride on it). */
export type DeclaredMember = { readonly family: string; readonly name: string; readonly data: unknown };

/**
 * What member `Member` supplies on host `H` (its `"~parts"`). For a union of members it is a part every one of them
 * takes (their parts' intersection), so a loop over `[Desk, Room]` can't hand Room a part only Desk takes: the union is
 * not distributed over, its members' parts meet as the parameters of `PartTaker`'s functions do.
 */
export type MemberPart<Member, H extends FamilyHost> = [PartTaker<Member, H>] extends [never]
	? never
	: PartTaker<Member, H> extends (part: infer Part) => void
		? Part
		: never;

/** A function taking member `Member`'s part on host `H`: one per member of a union (distributed). */
type PartTaker<Member, H extends FamilyHost> = Member extends { readonly "~parts"?: infer Parts extends FamilyParts }
	? (part: Parts[H]) => void
	: never;

/**
 * What a family member of a `defineThingFamily` family declares (target §7): its version, who makes things of it, its
 * config's schema, its make input (whose `config` field, when it has one, is the thing's first config: its schema is
 * `config` itself), and how a config written at an older version reads now (`migrate`, pure, declared with the config's
 * first change of meaning: never on version 1; without it an older config reads as it is).
 */
export type FamilyMemberData<C extends Schema, I extends Schema> = {
	readonly version: number;
	readonly makers: Makers;
	readonly config: C;
	readonly input: I;
	readonly migrate?: (old: unknown, from: number) => Static<C>;
};

/**
 * Refuses (in the types) a member input whose `config` field is not the member's config: a property the declaration
 * lacks, so the call fails to compile.
 */
type ReservedConfig<C extends Schema, I extends Schema> = "config" extends keyof Static<I>
	? [Static<I>["config"]] extends [Static<C>]
		? [Static<C>] extends [Static<I>["config"]]
			? unknown
			: ConfigRefused
		: ConfigRefused
	: unknown;

/** What a member input whose `config` isn't the member's config schema lacks (see `ReservedConfig`). */
type ConfigRefused = { readonly "~config": "an input's config field is the member's config schema" };

/**
 * Checks a `defineThingFamily` member's declaration at runtime (beyond what its types can say): its input is a plain
 * object schema (`obj(...)`, not a union: the reserved `config` field must be the one place a first config comes
 * from); its `config` field, if any, is required and is the member's `config` schema itself; `migrate` only after
 * version 1.
 */
export function checkFamilyMember(name: string, data: FamilyMemberData<Schema, Schema>): void {
	// The declaration policy's own check of a schema: JSON Schema's `type`, `properties` and `required`.
	const input = data.input as {
		readonly type?: unknown;
		readonly properties?: Readonly<Record<string, Schema>>;
		readonly required?: string[];
	};
	if (input.type !== "object" || input.properties === undefined) {
		throw new Error(`${name}: its input must be an object schema (obj)`);
	}
	const config = input.properties.config;
	if (config !== undefined && (config !== data.config || input.required?.includes("config") !== true)) {
		throw new Error(`${name}: its input's config field must be required and its config schema itself`);
	}
	if (data.migrate !== undefined && data.version === 1) throw new Error(`${name}: version 1 has no config to migrate`);
}

/**
 * How each sort of family declares its members, by tag, for a family of contract `C` and parts `P`: a
 * `defineThingFamily` family's (`thing`) and the workspace family's (`workspace`, from `workspace.ts`). A family's
 * declarer is made from its kind, so a next version (`evolve`) checks its members against the next contract.
 */
export interface MemberDeclarers<C extends Contract, P extends FamilyParts> {
	readonly thing: DeclareMember<P, C["name"]>;
	readonly workspace: DeclareWorkspaceMember<C>;
}

/** The sort of a family's member declarer (see `MemberDeclarers`). */
export type DeclarerTag = keyof MemberDeclarers<Contract, FamilyParts>;

/** Makes a family's member declarer from its kind (the family's, or a next version's). */
export type DeclarerOf<P extends FamilyParts, D extends DeclarerTag> = <C extends Contract>(
	kind: ThingKind<C, unknown>,
) => MemberDeclarers<C, P>[D];

/**
 * A family: its kind (contract `C`, input `I`) and how to declare its members (declarer sort `D`, made from the kind).
 * Its next version (`evolve`, as a kind's) is the same family, its declarer made from the next kind.
 */
export type FamilyKind<C extends Contract, I, P extends FamilyParts, D extends DeclarerTag> = Omit<
	ThingKind<C, I>,
	"evolve"
> & {
	readonly familyMember: MemberDeclarers<C, P>[D];
	/** Type only: what its members supply on each host. */
	readonly "~parts"?: P;
	/** The family's next version: `ThingKind.evolve`'s, the same family. */
	evolve<E extends Edits, const In extends Schema = never>(
		edit: (editor: EditorOf<C>) => E & KeepsName<C, E>,
		data?: KindData<TickName<Next<C, E>>, In>,
	): FamilyKind<Next<C, E>, [In] extends [never] ? I : Static<In>, P, D>;
};

/** How `defineThingFamily` family `F` declares its members: their `making` gets their input typed. */
type DeclareMember<P extends FamilyParts, F extends string> = <const C extends Schema, const I extends Schema>(
	name: string,
	data: FamilyMemberData<C, I> & ReservedConfig<C, I>,
) => FamilyMember<P, FamilyMemberData<C, I>, Static<C>, Static<I>, Making<Static<I>>, F>;

/**
 * Declares family `name` (target §7): a kind as `defineThing` declares it (its ticks, views, default ticks and harness
 * part are the family's, once), whose family members other plugins contribute; `familyMembers` gives the types of what
 * a family member supplies on each host.
 */
export function defineThingFamily<
	const N extends string,
	const V extends number,
	const T extends ChordTicks,
	P extends FamilyParts & { readonly server: ServerFunctions<P["server"]> },
	const S extends States = Record<never, never>,
	const M extends Methods = Record<never, never>,
	const E extends Events = Record<never, never>,
	const I extends Schema = Schema,
>(
	name: N,
	declaration: Declaration<N, V, S, M, E, T, I> & { readonly familyMembers: FamilyMemberParts<P> },
): FamilyKind<ThingContract<N, V, S, M, E, T>, Static<I>, P, "thing"> {
	const kind = declareKind<N, V, T, S, M, E, I>(name, declaration, "many");
	// The family's name never changes with its versions: one declarer serves them all.
	const declare: DeclarerOf<P, "thing"> = () => (memberName, data) => {
		checkFamilyMember(memberName, data);
		return memberOf(name, memberName, data);
	};
	return familyOf(kind, declare);
}

/**
 * `kind` as a family whose members the declarer `declarer` makes from the kind declares; its next versions too, each
 * with the declarer of its own kind.
 */
export function familyOf<C extends Contract, I, P extends FamilyParts, D extends DeclarerTag>(
	kind: ThingKind<C, I>,
	declarer: DeclarerOf<P, D>,
): FamilyKind<C, I, P, D> {
	return {
		...kind,
		evolve<E extends Edits, const In extends Schema = never>(
			edit: (editor: EditorOf<C>) => E & KeepsName<C, E>,
			data?: KindData<TickName<Next<C, E>>, In>,
		): FamilyKind<Next<C, E>, [In] extends [never] ? I : Static<In>, P, D> {
			return familyOf<Next<C, E>, [In] extends [never] ? I : Static<In>, P, D>(
				kind.evolve<E, In>(edit, data),
				declarer,
			);
		},
		familyMember: declarer(kind),
	};
}

/** Family `family`'s member `name` declaring `data` (data only: the host helpers contribute its parts). */
export function memberOf<P extends FamilyParts, Data, Config, Input, M, F extends string>(
	family: F,
	name: string,
	data: Data,
): FamilyMember<P, Data, Config, Input, M, F> {
	checkName(name, "a family member's name");
	return { family, name, data };
}
