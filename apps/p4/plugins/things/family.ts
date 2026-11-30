// Families (target §7; decisions 117, 150, 171; D38, D46 (E), D243): one kind whose implementations, its family
// members, come from plugins. `defineThingFamily` declares the kind as `defineThing` does, with the types of what a
// family member supplies on each host (`familyMemberParts`); `Family.familyMember(name, ...)` declares a family
// member (data only). Family members live in three shared registries the things plugin serves, one per host
// (`things.family-members.server`, `.worker`, `.page`), each a map by family and member name. A facet contributes a
// member's part on its host with `thingFamilyMemberServer`, `thingFamilyMemberHarness` or `thingFamilyMemberPage`
// (D289; `contributeMember` here, through the setup-scoped collector, D243: one contribution per facet and registry,
// any number of members and families). What uses families beyond the declaration (config, Make per family member,
// uninstalled members, reading them: `familyMembersOf`) is ERNDL-1245's. Data only: contract files import it.
//
// Import order (D265): `/v1` is the entry. It re-exports this module, and this module imports `/v1`, so importing this
// file before `@earendil-works/p4/v1` throws a `ReferenceError` (a name used before the cycle initialized it). Plugin
// authors import only `/v1`; the things plugin's own tests import `/v1` first (testing.md).

import {
	type ComposeContext,
	type Contract,
	defineRegistry,
	type FacetHost,
	type FacetSelf,
	type P4Principal,
	type Registry,
	type RegistryTable,
	type Schema,
	type Static,
	type TableItem,
	type TickName,
} from "@earendil-works/p4/v1";
import { collect, collectedByKey } from "./collect.ts";
import type { MakeProps, Making, ServerHooks } from "./hooks.ts";
import {
	type ChordTicks,
	checkName,
	type Declaration,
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

/** The family members of every family on one host: by family, then by family member (the first by plugin name wins). */
export type FamilyMembersTable = ReadonlyMap<string, ReadonlyMap<string, TableItem<FamilyMemberEntry>>>;

/** The shared registries, one per host (D46 (E)): each facet contributes every family member it brings, once. */
export const FamilyMemberRegistries: {
	readonly [H in FamilyHost]: Registry<readonly FamilyMemberEntry[], FamilyMembersTable>;
} = {
	server: defineRegistry("things.family-members.server", { version: 1 }),
	worker: defineRegistry("things.family-members.worker", { version: 1 }),
	page: defineRegistry("things.family-members.page", { version: 1 }),
};

/** Serves the shared family-member registries of the hosts `host` is (the things plugin's facet on each host). */
export function serveFamilyMembers(host: FacetHost<P4Principal>, on: FamilyHost): void {
	host.serve(FamilyMemberRegistries[on], { compose: composeFamilyMembers });
}

/**
 * A shared registry's value: every contribution's family members by family, then by name; a name taken already is
 * reported naming both plugins, the first by plugin name keeps it (target §7, the duplicates' rule).
 */
function composeFamilyMembers(
	table: RegistryTable<readonly FamilyMemberEntry[]>,
	{ report }: ComposeContext,
): FamilyMembersTable {
	const byKey = collectedByKey(table, (entry) => `${entry.family}/${entry.familyMember}`, report);
	const families = new Map<string, Map<string, TableItem<FamilyMemberEntry>>>();
	for (const item of byKey.values()) {
		const family = families.get(item.value.family) ?? new Map<string, TableItem<FamilyMemberEntry>>();
		families.set(item.value.family, family.set(item.value.familyMember, item));
	}
	return families;
}

/**
 * Contributes family member `member`'s `part` on host `host`, through the facet's one contribution to that host's
 * shared registry (D243): the host helpers' work (`thingFamilyMemberServer`, `thingFamilyMemberHarness`,
 * `thingFamilyMemberPage`).
 */
export function contributeMember(self: FacetSelf, host: FamilyHost, member: DeclaredMember, part: unknown): void {
	collect(self, FamilyMemberRegistries[host], [
		{ family: member.family, familyMember: member.name, data: member.data, part },
	]);
}

/**
 * The family members of family `family` in `table` (a host's shared registry's value), by name. Its reader in server
 * code is ERNDL-1245's `familyMembersOf` (B19); until then its tests use it.
 */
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

/** What a family member of a `defineThingFamily` family declares (target §7). */
export type FamilyMemberData<C extends Schema, I extends Schema> = {
	readonly version: number;
	readonly makers: Makers;
	readonly config: C;
	readonly input: I;
};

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
	data: FamilyMemberData<C, I>,
) => FamilyMember<P, FamilyMemberData<C, I>, Static<C>, Static<I>, Making<Static<I>>, F>;

/**
 * Declares family `name` (target §7): a kind as `defineThing` declares it (its ticks, views, default grants and harness
 * part are the family's, once), whose family members other plugins contribute; `familyMembers` gives the types of what
 * a family member supplies on each host.
 */
export function defineThingFamily<
	const N extends string,
	const V extends number,
	const T extends ChordTicks,
	P extends FamilyParts,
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
	const declare: DeclarerOf<P, "thing"> = () => (memberName, data) => memberOf(name, memberName, data);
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
