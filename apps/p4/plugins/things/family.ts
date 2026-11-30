// Families (target §7; decisions 117, 150, 171; D38, D46 (E), D243): one kind whose implementations, its family
// members, come from plugins. `defineThingFamily` declares the kind as `defineThing` does, with the types of what a
// family member supplies on each host (`familyMemberParts`); `Family.familyMember(name, ...)` declares a family
// member (data only), whose helpers turn a host's part into the family's entry. Family members live in three shared
// registries the things plugin serves, one per host (`things.family-members.server`, `.worker`, `.page`), each a map
// by family and member name; `Family.familyMembers.<host>` are typed views over them. A facet contributes through
// `familyMembers(self, view, parts)`, the setup-scoped collector (D243): one contribution per facet and registry, any
// number of families. What uses families beyond the declaration (config, Make per family member, uninstalled members,
// `familyMembersOf`) is ERNDL-1245's. Data only: contract files import it.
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

/** A family's typed view over one host's shared registry: its family members' parts of type `Part`. */
export type FamilyMembersView<Part> = {
	readonly family: string;
	readonly host: FamilyHost;
	readonly registry: Registry<readonly FamilyMemberEntry[], FamilyMembersTable>;
	/** Type only: the part's type. */
	readonly "~part"?: Part;
};

/**
 * Contributes `entries` (a facet's family members of one family on one host) to the host's shared registry, through the
 * facet's one contribution (D243): a facet may bring members of several families.
 */
export function familyMembers<Part>(
	self: FacetSelf,
	view: FamilyMembersView<Part>,
	entries: readonly FamilyMemberEntry<Part>[],
): void {
	// Every family's view on a host is over the one shared registry, and each entry is filed under its own family.
	collect(self, view.registry, entries);
}

/**
 * The family members of `view`'s family in `table` (a host's shared registry's value), by name. Its reader in server
 * code is ERNDL-1245's `familyMembersOf` (B19); until then its tests use it.
 */
export function familyMembersIn<Part>(
	table: FamilyMembersTable,
	view: FamilyMembersView<Part>,
): ReadonlyMap<string, TableItem<FamilyMemberEntry<Part>>> {
	// The table holds every family's entries; a view's family's are of its part type (its members' helpers made them).
	return (table.get(view.family) ?? NONE) as ReadonlyMap<string, TableItem<FamilyMemberEntry<Part>>>;
}

const NONE: ReadonlyMap<string, TableItem<FamilyMemberEntry>> = new Map();

/**
 * A family member as family `F` declares it (target §7): data only, and its helpers per host; its `making` gets `M`
 * (`Making` of its input, a workspace member's `WorkspaceMaking`).
 */
export type FamilyMember<P extends FamilyParts, Data, Config, Input, M = Making<Input>, F extends string = string> = {
	readonly family: F;
	readonly name: string;
	readonly data: Data;
	/** The family's server functions with the stored config first, and the hooks: the family's entry. */
	server(part: FamilyMemberPart<P["server"], Config, M>): FamilyMemberEntry<FamilyMemberPart<P["server"], Config, M>>;
	worker(part: P["worker"]): FamilyMemberEntry<P["worker"]>;
	page(part: PagePart<P["page"], Input>): FamilyMemberEntry<PagePart<P["page"], Input>>;
	/** Type only: the input's type. */
	readonly "~input"?: Input;
};

/** What a family member of a `defineThingFamily` family declares (target §7). */
export type FamilyMemberData<C extends Schema, I extends Schema> = {
	readonly version: number;
	readonly makers: Makers;
	readonly config: C;
	readonly input: I;
};

/**
 * A family: its kind (contract `C`, input `I`), how to declare its members (`Member`), and its views per host, whose
 * server parts' `making` gets `M` with any input. Its next version (`evolve`, as a kind's) is the same family: its
 * members' declarer and views carried over.
 */
export type FamilyKind<C extends Contract, I, P extends FamilyParts, Member, M = Making<unknown>> = Omit<
	ThingKind<C, I>,
	"evolve"
> & {
	readonly familyMember: Member;
	readonly familyMembers: { readonly [H in FamilyHost]: FamilyMembersView<FamilyMemberEntryPart<P, H, M>> };
	/** The family's next version: `ThingKind.evolve`'s, the same family. */
	evolve<E extends Edits, const In extends Schema = never>(
		edit: (editor: EditorOf<C>) => E & KeepsName<C, E>,
		data?: KindData<TickName<Next<C, E>>, In>,
	): FamilyKind<Next<C, E>, [In] extends [never] ? I : Static<In>, P, Member, M>;
};

/** The part type a family's view of host `H` holds (the member's adapted server part on the server). */
type FamilyMemberEntryPart<P extends FamilyParts, H extends FamilyHost, M> = H extends "server"
	? FamilyMemberPart<P["server"], unknown, M>
	: P[H];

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
): FamilyKind<ThingContract<N, V, S, M, E, T>, Static<I>, P, DeclareMember<P, N>> {
	const kind = declareKind<N, V, T, S, M, E, I>(name, declaration, "many");
	const declare: DeclareMember<P, N> = (memberName, data) => memberOf(name, memberName, data);
	return familyOf(kind, declare);
}

/** `kind` as a family whose members `familyMember` declares, with its views per host; its next versions too. */
export function familyOf<C extends Contract, I, P extends FamilyParts, Member, M = Making<unknown>>(
	kind: ThingKind<C, I>,
	familyMember: Member,
): FamilyKind<C, I, P, Member, M> {
	const family = kind.name;
	return {
		...kind,
		evolve<E extends Edits, const In extends Schema = never>(
			edit: (editor: EditorOf<C>) => E & KeepsName<C, E>,
			data?: KindData<TickName<Next<C, E>>, In>,
		): FamilyKind<Next<C, E>, [In] extends [never] ? I : Static<In>, P, Member, M> {
			return familyOf<Next<C, E>, [In] extends [never] ? I : Static<In>, P, Member, M>(
				kind.evolve<E, In>(edit, data),
				familyMember,
			);
		},
		familyMember,
		familyMembers: {
			server: { family, host: "server", registry: FamilyMemberRegistries.server },
			worker: { family, host: "worker", registry: FamilyMemberRegistries.worker },
			page: { family, host: "page", registry: FamilyMemberRegistries.page },
		},
	};
}

/** Family `family`'s member `name` declaring `data`: its helpers make its entries per host. */
export function memberOf<P extends FamilyParts, Data, Config, Input, M, F extends string>(
	family: F,
	name: string,
	data: Data,
): FamilyMember<P, Data, Config, Input, M, F> {
	checkName(name, "a family member's name");
	const entry = <Part>(part: Part): FamilyMemberEntry<Part> => ({ family, familyMember: name, data, part });
	return { family, name, data, server: entry, worker: entry, page: entry };
}
