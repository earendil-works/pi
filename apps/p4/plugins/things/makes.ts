// What a caller may make in a workspace (target §8, `makes`; decisions 114, 168, 170): Make ticks are tick rows on a
// workspace's own thing with reserved names (`@make:*`, `@make:<kind>`, `@make:<kind>/<familyMember>`), built only by
// `makeTick` and `MAKE_ANY`. A tick covers pairs (kind, family member): `*` every pair, `<kind>` every member of the
// kind, `<kind>/<member>` that one. A party's rows offer the pairs one of its given ticks covers and none of its
// withheld ticks covers; the caller's offer is the union over the parties they count as, less what a tick withheld from
// their named party covers (by every route, item 106), capped by the ceiling: the kind's and the member's `makers`
// admit the caller (an agent only kinds that give agents a tick, decision 168), the member is installed (the server's
// registry), and a workspace family member only where this workspace holds workspaces and its `madeIn` names this
// workspace's member. The make catalog (the registered kinds and installed members as these rules read them) is built
// once per kinds and family-members generation; `makes` is computed from it and the caller's rows, never stored.

import { arr, lit, obj, type Static, str, type TableItem, union } from "@earendil-works/p4/v1";
import { WORKSPACE_KIND } from "./contract.ts";
import type { FamilyMembersTable } from "./family.ts";
import type { KindInfo, Makers } from "./kind.ts";

/** A Make tick's name: reserved (`@`), never a kind's own tick. */
export type MakeTick = `@make:${string}`;

/** The Make tick that covers every kind and family member, also those installed later. */
export const MAKE_ANY = "@make:*";

const PREFIX = "@make:";

/**
 * What a caller may make in a workspace: per kind the family members offered, `"all"` when every installed member of
 * the kind is (a `defineThing` kind's one member: always).
 */
export const Makes = arr(obj({ kind: str(), familyMembers: union([lit("all"), arr(str())]) }));

/** What a caller may make in a workspace (see `Makes`). */
export type Makes = Static<typeof Makes>;

/** A family member of kind `K`: its declaration names `K`'s family (target §8: `makeTick(MachineKind, SshHost)`). */
export type MemberOfKind<K extends { readonly name: string }> = {
	readonly name: string;
	// A kind's contract carries its name as a literal type (a plain `{ name }`, the make path's, any name).
	readonly family: K extends { readonly contract: { readonly name: infer N extends string } } ? N : string;
};

/** The Make tick of kind `Kind` (every family member of a family), or of its family member `familyMember` only. */
export function makeTick<K extends { readonly name: string }>(Kind: K, familyMember?: MemberOfKind<K>): MakeTick {
	return familyMember === undefined ? `${PREFIX}${Kind.name}` : `${PREFIX}${Kind.name}/${familyMember.name}`;
}

/** Whether `tick` is a Make tick (reserved: a kind's own tick never starts so). */
export function isMakeTick(tick: string): tick is MakeTick {
	return tick.startsWith(PREFIX);
}

/** What Make tick `tick` names: every kind (`any`), or a kind and perhaps one of its family members. */
export function makeTickTarget(
	tick: MakeTick,
): { readonly kind: "any" } | { readonly kind: "kind"; readonly name: string; readonly familyMember?: string } {
	if (tick === MAKE_ANY) return { kind: "any" };
	const named = tick.slice(PREFIX.length);
	const slash = named.indexOf("/");
	return slash === -1
		? { kind: "kind", name: named }
		: { kind: "kind", name: named.slice(0, slash), familyMember: named.slice(slash + 1) };
}

/** Whether `makes` offers kind `Kind`: one of its family members, or `familyMember` when named. */
export function mayMake<K extends { readonly name: string }>(
	makes: Makes,
	Kind: K,
	familyMember?: MemberOfKind<K>,
): boolean {
	const entry = makes.find(({ kind }) => kind === Kind.name);
	if (entry === undefined) return false;
	return (
		familyMember === undefined || entry.familyMembers === "all" || entry.familyMembers.includes(familyMember.name)
	);
}

/** Who makes, for the ceiling: a person (the owner too) or a session's agent. */
type Maker = "person" | "agent";

/** One installed family member as the rules read it, with the Make tick that names it alone. */
type CatalogMember = {
	readonly name: string;
	readonly makers: Makers;
	/** A workspace family member's parent members (absent: any that holds workspaces). */
	readonly madeIn: readonly string[] | undefined;
	readonly tick: MakeTick;
};

/** One registered kind as the rules read it: its makers, whether it gives agents a tick, its installed members. */
type CatalogKind = {
	readonly name: string;
	readonly makers: Makers;
	readonly agents: boolean;
	readonly tick: MakeTick;
	readonly members: readonly CatalogMember[];
};

/** A workspace family member's data the make rules and `info.app` read. */
export type CatalogWorkspaceMember = { readonly leaf: boolean; readonly app: string | undefined };

/**
 * The registered kinds and installed family members as `makes` and `info.app` read them, one per kinds and
 * family-members generation (kinds by name, members by name).
 */
export type MakeCatalog = {
	readonly kinds: readonly CatalogKind[];
	/** Workspace family member `familyMember`'s data; `undefined` while it is not installed. */
	workspaceMember(familyMember: string): CatalogWorkspaceMember | undefined;
	/** What an owner may make in a workspace of family member `here`: every pair the ceiling admits for people. */
	ownerMakes(here: string): Makes;
};

/** What a family member declares that the catalog reads (a family's helpers' data: `family.ts`, `workspace.ts`). */
type MemberData = {
	readonly makers: Makers;
	readonly madeIn?: readonly string[];
	readonly leaf?: boolean;
	readonly app?: string;
};

/** The catalog of `kinds` (the registered kinds) and `members` (the server's installed family members). */
export function catalogOf(kinds: ReadonlyMap<string, TableItem<KindInfo>>, members: FamilyMembersTable): MakeCatalog {
	const listed: CatalogKind[] = [];
	const workspaceMembers = new Map<string, CatalogWorkspaceMember>();
	for (const [name, { value }] of [...kinds].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
		const own: CatalogMember[] = [];
		if (value.family === "one") own.push({ name, makers: value.makers, madeIn: undefined, tick: `${PREFIX}${name}` });
		for (const [member, item] of members.get(name) ?? []) {
			// A family's members are declared with its helpers: their data has `makers` (a workspace member's `madeIn`, ...).
			const data = item.value.data as MemberData;
			own.push({ name: member, makers: data.makers, madeIn: data.madeIn, tick: `${PREFIX}${name}/${member}` });
			if (name === WORKSPACE_KIND) workspaceMembers.set(member, { leaf: data.leaf === true, app: data.app });
		}
		own.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
		const agents = Object.values(value.for).some((of) => of !== "people");
		listed.push({ name, makers: value.makers, agents, tick: `${PREFIX}${name}`, members: own });
	}
	const owners = new Map<string, Makes>();
	const catalog: MakeCatalog = {
		kinds: listed,
		workspaceMember: (familyMember) => workspaceMembers.get(familyMember),
		ownerMakes: (here) => {
			let makes = owners.get(here);
			if (makes === undefined) {
				makes = offerOf(catalog, here, "person", () => true);
				owners.set(here, makes);
			}
			return makes;
		},
	};
	return catalog;
}

/** A party's Make ticks in a workspace: those it is given there and those withheld from it there. */
export type MakeRows = {
	readonly given: ReadonlyMap<string, ReadonlySet<string>>;
	readonly withheld: ReadonlyMap<string, ReadonlySet<string>>;
};

/** Whether two workspaces' Make rows say the same: party by party, tick by tick. */
export function sameMakeRows(a: MakeRows, b: MakeRows): boolean {
	return sameTicksOf(a.given, b.given) && sameTicksOf(a.withheld, b.withheld);
}

/** Whether two maps of each party's ticks hold the same parties with the same ticks. */
function sameTicksOf(
	a: ReadonlyMap<string, ReadonlySet<string>>,
	b: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
	if (a.size !== b.size) return false;
	for (const [party, ticks] of a) {
		const other = b.get(party);
		if (other === undefined || other.size !== ticks.size) return false;
		for (const tick of ticks) if (!other.has(tick)) return false;
	}
	return true;
}

/**
 * What a caller counting as `parties` (`named`: their own party, whose withheld ticks hold by every route) may make in
 * a workspace of family member `here` whose own rows are `rows` (the file's head).
 */
export function makesOf(
	rows: MakeRows,
	parties: readonly string[],
	named: string | undefined,
	maker: Maker,
	here: string,
	catalog: MakeCatalog,
): Makes {
	const takenFromNamed = named === undefined ? undefined : rows.withheld.get(named);
	return offerOf(catalog, here, maker, (kind, member) => {
		if (takenFromNamed !== undefined && covers(takenFromNamed, kind, member)) return false;
		for (const party of parties) {
			const given = rows.given.get(party);
			if (given === undefined || !covers(given, kind, member)) continue;
			const withheld = rows.withheld.get(party);
			if (withheld === undefined || !covers(withheld, kind, member)) return true;
		}
		return false;
	});
}

/** Whether one of `ticks` covers the pair (`kind`, `member`). */
function covers(ticks: ReadonlySet<string>, kind: CatalogKind, member: CatalogMember): boolean {
	return ticks.has(MAKE_ANY) || ticks.has(kind.tick) || ticks.has(member.tick);
}

/** The pairs `offered` names within the ceiling for `maker` in a workspace of family member `here`, as `Makes`. */
function offerOf(
	catalog: MakeCatalog,
	here: string,
	maker: Maker,
	offered: (kind: CatalogKind, member: CatalogMember) => boolean,
): Makes {
	// A workspace whose family member isn't installed may be a leaf: it holds no workspaces (as the tree's write says).
	const holdsWorkspaces = catalog.workspaceMember(here)?.leaf === false;
	const makes: Makes = [];
	for (const kind of catalog.kinds) {
		if (!admits(kind.makers, maker) || (maker === "agent" && !kind.agents)) continue;
		if (kind.name === WORKSPACE_KIND && !holdsWorkspaces) continue;
		const members: string[] = [];
		for (const member of kind.members) {
			if (!admits(member.makers, maker)) continue;
			if (member.madeIn !== undefined && !member.madeIn.includes(here)) continue;
			if (offered(kind, member)) members.push(member.name);
		}
		if (members.length === 0) continue;
		makes.push({ kind: kind.name, familyMembers: members.length === kind.members.length ? "all" : members });
	}
	return makes;
}

/** Whether `makers` lets `maker` make: `anyone` both, `people` persons, `plugin` nobody (server code only). */
function admits(makers: Makers, maker: Maker): boolean {
	return makers === "anyone" || (makers === "people" && maker === "person");
}

/** Whether two catalogs say the same of what `makes` and `info.app` read: field by field. */
export function sameCatalog(a: MakeCatalog, b: MakeCatalog): boolean {
	if (a.kinds.length !== b.kinds.length) return false;
	for (let i = 0; i < a.kinds.length; i++) {
		const x = a.kinds[i]!;
		const y = b.kinds[i]!;
		if (x.name !== y.name || x.makers !== y.makers || x.agents !== y.agents) return false;
		if (x.members.length !== y.members.length) return false;
		for (let j = 0; j < x.members.length; j++) {
			const m = x.members[j]!;
			const n = y.members[j]!;
			if (m.name !== n.name || m.makers !== n.makers || !sameList(m.madeIn, n.madeIn)) return false;
			if (x.name !== WORKSPACE_KIND) continue;
			const p = a.workspaceMember(m.name)!;
			const q = b.workspaceMember(n.name)!;
			if (p.leaf !== q.leaf || p.app !== q.app) return false;
		}
	}
	return true;
}

/** Whether two optional lists of names are the same, name by name. */
function sameList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether two `Makes` say the same: kind by kind, member by member. */
export function sameMakes(a: Makes, b: Makes): boolean {
	if (a === b) return true;
	if (a.length !== b.length) return false;
	return a.every((entry, i) => {
		const other = b[i]!;
		if (entry.kind !== other.kind) return false;
		if (entry.familyMembers === "all" || other.familyMembers === "all")
			return entry.familyMembers === other.familyMembers;
		return sameList(entry.familyMembers, other.familyMembers);
	});
}
