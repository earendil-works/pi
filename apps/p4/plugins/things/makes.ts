// What a caller may make in a workspace (target §8, `makes`; decisions 114, 168, 170): Make ticks are tick rows on a
// workspace's own line with reserved names (`@make:*`, `@make:<kind>`, `@make:<interface>`), built only by `makeTick`
// and `MAKE_ANY`. One name space: a thing kind, a workspace kind and an interface never share a name (each serves
// `<name>.kind`). A tick covers kinds: `*` every kind, `<kind>` that one, `<interface>` every kind implementing it, now
// or later. A party's rows offer the kinds one of its given ticks covers and none of its withheld ticks covers (an
// exact kind withheld wins over its interface given); the caller's offer is the union over the parties they count as,
// less what a tick withheld from their named party covers (by every route, item 106), capped by the ceiling: the kind's
// `makers` admit the caller (an agent only kinds that give agents a tick, decision 168), and a workspace kind only where
// this workspace holds workspaces and its `madeIn` names this workspace's kind. The make catalog (the registered thing
// kinds and workspace kinds as these rules read them) is built once per registries' generation; `makes` is computed
// from it and the caller's rows, never stored.

import { arr, type Static, str, type TableItem } from "@earendil-works/p4/v1";
import { WORKSPACE_KIND } from "./contract.ts";
import type { KindInfo, Makers } from "./kind.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/** A Make tick's name: reserved (`@`), never a kind's own tick. */
export type MakeTick = `@make:${string}`;

/** The Make tick that covers every kind, also those installed later. */
export const MAKE_ANY = "@make:*";

const PREFIX = "@make:";

/** What a caller may make in a workspace: the names of the kinds (thing kinds and workspace kinds), sorted. */
export const Makes = arr(str());

/** What a caller may make in a workspace (see `Makes`). */
export type Makes = Static<typeof Makes>;

/**
 * The Make tick of `of`: a thing kind, a workspace kind, or an interface (every kind implementing it, each capped by its
 * own `makers`).
 */
export function makeTick(of: { readonly name: string }): MakeTick {
	return `${PREFIX}${of.name}`;
}

/** Whether `tick` is a Make tick (reserved: a kind's own tick never starts so). */
export function isMakeTick(tick: string): tick is MakeTick {
	return tick.startsWith(PREFIX);
}

/** What Make tick `tick` names: every kind (`any`), or one name (a kind's or an interface's). */
export function makeTickTarget(
	tick: MakeTick,
): { readonly kind: "any" } | { readonly kind: "name"; readonly name: string } {
	return tick === MAKE_ANY ? { kind: "any" } : { kind: "name", name: tick.slice(PREFIX.length) };
}

/** Whether `makes` offers kind `Kind` (a thing kind or a workspace kind). */
export function mayMake(makes: Makes, Kind: { readonly name: string }): boolean {
	return makes.includes(Kind.name);
}

/** Who makes, for the ceiling: a person (the owner too) or a session's agent. */
type Maker = "person" | "agent";

/** A workspace kind's data the make rules and `info.app` read. */
export type CatalogWorkspaceKind = {
	readonly leaf: boolean;
	readonly madeIn: readonly string[] | undefined;
	readonly app: string | undefined;
};

/**
 * One registered kind as the rules read it: its makers, whether it gives agents a tick, its Make tick and its
 * interface's (none for a kind implementing none), and a workspace kind's data.
 */
type CatalogKind = {
	readonly name: string;
	readonly makers: Makers;
	readonly agents: boolean;
	readonly tick: MakeTick;
	readonly interfaceTick: MakeTick | undefined;
	readonly workspace: CatalogWorkspaceKind | undefined;
};

/**
 * The registered kinds as `makes` and `info.app` read them, one per registries' generation (kinds by name).
 */
export type MakeCatalog = {
	readonly kinds: readonly CatalogKind[];
	/** Workspace kind `kind`'s data; `undefined` while no plugin registers it. */
	workspaceKind(kind: string): CatalogWorkspaceKind | undefined;
	/** What an owner may make in a workspace of workspace kind `here`: every kind the ceiling admits for people. */
	ownerMakes(here: string): Makes;
};

/**
 * The catalog of `kinds` (the registered thing kinds; the `Workspace` contract's own entry is no kind anyone makes) and
 * `workspaceKinds` (the registered workspace kinds).
 */
export function catalogOf(
	kinds: ReadonlyMap<string, TableItem<KindInfo>>,
	workspaceKinds: ReadonlyMap<string, TableItem<WorkspaceKindInfo>>,
): MakeCatalog {
	const listed: CatalogKind[] = [];
	const byWorkspaceKind = new Map<string, CatalogWorkspaceKind>();
	for (const [name, { value }] of kinds) {
		if (name === WORKSPACE_KIND) continue;
		const agents = Object.values(value.for).some((of) => of !== "people");
		const face = value.interface;
		const interfaceTick = face === undefined ? undefined : makeTick(face);
		listed.push({ name, makers: value.makers, agents, tick: makeTick(value), interfaceTick, workspace: undefined });
	}
	for (const [name, { value }] of workspaceKinds) {
		const workspace = { leaf: value.leaf, madeIn: value.madeIn, app: value.app };
		byWorkspaceKind.set(name, workspace);
		// A workspace's ticks are for all (a setup agent may hold them): every workspace kind gives agents a tick.
		listed.push({
			name,
			makers: value.makers,
			agents: true,
			tick: makeTick(value),
			interfaceTick: undefined,
			workspace,
		});
	}
	listed.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const owners = new Map<string, Makes>();
	const catalog: MakeCatalog = {
		kinds: listed,
		workspaceKind: (kind) => byWorkspaceKind.get(kind),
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
 * a workspace of workspace kind `here` whose own rows are `rows` (the file's head).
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
	return offerOf(catalog, here, maker, (kind) => {
		if (takenFromNamed !== undefined && covers(takenFromNamed, kind)) return false;
		for (const party of parties) {
			const given = rows.given.get(party);
			if (given === undefined || !covers(given, kind)) continue;
			const withheld = rows.withheld.get(party);
			if (withheld === undefined || !covers(withheld, kind)) return true;
		}
		return false;
	});
}

/** Whether one of `ticks` covers `kind`: every kind, the kind itself, or its interface. */
function covers(ticks: ReadonlySet<string>, kind: CatalogKind): boolean {
	return (
		ticks.has(MAKE_ANY) || ticks.has(kind.tick) || (kind.interfaceTick !== undefined && ticks.has(kind.interfaceTick))
	);
}

/** The kinds `offered` names within the ceiling for `maker` in a workspace of workspace kind `here`, as `Makes`. */
function offerOf(catalog: MakeCatalog, here: string, maker: Maker, offered: (kind: CatalogKind) => boolean): Makes {
	// A workspace whose kind no plugin registers may be a leaf: it holds no workspaces (as the tree's write says).
	const holdsWorkspaces = catalog.workspaceKind(here)?.leaf === false;
	const makes: string[] = [];
	for (const kind of catalog.kinds) {
		if (!admits(kind.makers, maker) || (maker === "agent" && !kind.agents)) continue;
		if (kind.workspace !== undefined) {
			if (!holdsWorkspaces) continue;
			if (kind.workspace.madeIn !== undefined && !kind.workspace.madeIn.includes(here)) continue;
		}
		if (offered(kind)) makes.push(kind.name);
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
		if (x.interfaceTick !== y.interfaceTick) return false;
		if (x.workspace === undefined || y.workspace === undefined) {
			if (x.workspace !== y.workspace) return false;
			continue;
		}
		const p = x.workspace;
		const q = y.workspace;
		if (p.leaf !== q.leaf || p.app !== q.app || !sameList(p.madeIn, q.madeIn)) return false;
	}
	return true;
}

/** Whether two optional lists of names are the same, name by name. */
function sameList(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether two `Makes` say the same, name by name. */
export function sameMakes(a: Makes, b: Makes): boolean {
	return a === b || sameList(a, b);
}
