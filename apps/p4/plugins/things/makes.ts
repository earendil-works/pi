// What a caller may make in a workspace (target §8, `makes`; decisions 114, 168, 170): Make ticks are tick rows on a
// workspace's own line with reserved names (`@make:*`, `@make:<kind>`, `@make:<interface>`), built only by `makeTick`
// and `MAKE_ANY`. One name space: a thing kind, a workspace kind and an interface never share a name (each serves
// `<name>.kind`). A tick covers kinds: `*` every kind, `<kind>` that one, `<interface>` every kind implementing it, now
// or later. A party's rows offer the kinds one of its given ticks covers and none of its withheld ticks covers (an
// exact kind withheld wins over its interface given); the caller's offer is the union over the parties they count as,
// less what a tick withheld from their named party covers (by every route, item 106), capped by the ceiling: the kind's
// `makers` admit the caller (an agent only kinds that give agents a tick, decision 168), and a workspace kind only
// where this workspace holds workspaces and its `madeIn` names this workspace's kind. The make catalog (the registered
// thing kinds and workspace kinds as these rules read them) is built once per registries' generation; `makes` is
// computed from it and the caller's rows, never stored.

import { arr, KindName, type PartyKey, type Static, type TableItem } from "@earendil-works/p4/v1";
import { AGENTS, EVERYONE } from "./contract.ts";
import { implementedName, type OwnerHistories } from "./interface.ts";
import type { KindInfo, Makers } from "./kind.ts";
import type { Counted } from "./rules.ts";
import type { WorkspaceKindInfo } from "./workspace.ts";

/** A Make tick's name: reserved (`@`), never a kind's own tick. */
export type MakeTick = `@make:${string}`;

/** The Make tick that covers every kind, also those installed later. */
export const MAKE_ANY = "@make:*";

const PREFIX = "@make:";

/** What a caller may make in a workspace: the names of the kinds (thing kinds and workspace kinds), sorted. */
export const Makes = arr(KindName);

/** What a caller may make in a workspace (see `Makes`). */
export type Makes = Static<typeof Makes>;

/**
 * The Make tick of `kind`: a thing kind, a workspace kind, or an interface (every kind implementing it, each capped by
 * its own `makers`).
 */
export function makeTick(kind: { readonly name: string }): MakeTick {
	return `${PREFIX}${kind.name}`;
}

/** Whether `tick` is a Make tick (reserved: a kind's own tick never starts so). */
export function isMakeTick(tick: string): tick is MakeTick {
	return tick.startsWith(PREFIX);
}

/** What Make tick `tick` names: every kind (`any`), or one name (a kind's or an interface's). */
export function makeTickTarget(
	tick: MakeTick,
): { readonly kind: "any" } | { readonly kind: "name"; readonly name: KindName } {
	// The kind name `makeTick` wrote after the prefix.
	return tick === MAKE_ANY ? { kind: "any" } : { kind: "name", name: tick.slice(PREFIX.length) as KindName };
}

/** Whether `makes` offers kind `Kind` (a thing kind or a workspace kind). */
export function mayMake(makes: Makes, Kind: { readonly name: KindName }): boolean {
	return makes.includes(Kind.name);
}

/** Who makes, for the ceiling: a person (the owner too) or a session's agent. */
export type Maker = "person" | "agent";

/** A workspace kind's data the make rules read. */
export type CatalogWorkspaceKind = {
	readonly leaf: boolean;
	/** Whether its named agent party is put in at its make: its workspaces are sessions (the agents' picker's). */
	readonly agent: boolean;
	readonly madeIn: readonly KindName[] | undefined;
	/** Its guests defaults: the workspace ticks and Make ticks a Guests group gets where the Everyone row gives them. */
	readonly guests: readonly string[];
};

/**
 * One registered kind as the rules read it: its makers, whether it gives agents a tick, its Make tick; a thing kind's
 * interface's Make tick (none for a kind implementing none), a workspace kind's data.
 */
type CatalogKind = {
	readonly name: KindName;
	readonly makers: Makers;
	readonly agents: boolean;
	readonly tick: MakeTick;
} & (
	| { readonly kind: "thing"; readonly interfaceTick: MakeTick | undefined }
	| { readonly kind: "workspace"; readonly workspace: CatalogWorkspaceKind }
);

/**
 * The registered kinds as `makes` reads them, one per registries' generation (kinds by name).
 */
export type MakeCatalog = {
	readonly kinds: readonly CatalogKind[];
	/** Workspace kind `kind`'s data; `undefined` while no plugin registers it. */
	workspaceKind(kind: KindName): CatalogWorkspaceKind | undefined;
	/** What an owner may make in a workspace of workspace kind `here`: every kind the ceiling admits for people. */
	ownerMakes(here: KindName): Makes;
};

/** No guest defaults, as a set: what a caller who is no guest is never asked about. */
const NO_DEFAULTS: ReadonlySet<string> = new Set();

/** A kind's or workspace kind's guests defaults when it declares none. */
export const NO_GUESTS: readonly string[] = [];

/**
 * The catalog of `kinds` (the registered thing kinds) and `workspaceKinds` (the registered workspace kinds), with the
 * interfaces' owners `owners` installed: a kind's interface Make tick only where it is listed as implementing it
 * (`implementedName`).
 */
export function catalogOf(
	kinds: ReadonlyMap<KindName, TableItem<KindInfo>>,
	workspaceKinds: ReadonlyMap<KindName, TableItem<WorkspaceKindInfo>>,
	owners: OwnerHistories,
): MakeCatalog {
	const listed: CatalogKind[] = [];
	const byWorkspaceKind = new Map<KindName, CatalogWorkspaceKind>();
	for (const { value } of kinds.values()) {
		const { name } = value;
		const agents = Object.values(value.for).some((of) => of !== "people");
		const face = implementedName(value.interface, owners);
		const interfaceTick = face === "" ? undefined : makeTick({ name: face });
		listed.push({ kind: "thing", name, makers: value.makers, agents, tick: makeTick(value), interfaceTick });
	}
	for (const { value } of workspaceKinds.values()) {
		const { name } = value;
		const guests = value.defaultTicks?.guests ?? NO_GUESTS;
		const workspace = { leaf: value.leaf, agent: value.agent === true, madeIn: value.madeIn, guests };
		byWorkspaceKind.set(name, workspace);
		// A workspace's ticks are for all (a setup agent may hold them): every workspace kind gives agents a tick.
		listed.push({ kind: "workspace", name, makers: value.makers, agents: true, tick: makeTick(value), workspace });
	}
	listed.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
	const ownersMakes = new Map<KindName, Makes>();
	const catalog: MakeCatalog = {
		kinds: listed,
		workspaceKind: (kind) => byWorkspaceKind.get(kind),
		ownerMakes: (here) => {
			let makes = ownersMakes.get(here);
			if (makes === undefined) {
				makes = offerOf(catalog, here, "person", () => true);
				ownersMakes.set(here, makes);
			}
			return makes;
		},
	};
	return catalog;
}

/** A party's Make ticks in a workspace: those it is given there and those withheld from it there. */
export type MakeRows = {
	readonly given: ReadonlyMap<PartyKey, ReadonlySet<string>>;
	readonly withheld: ReadonlyMap<PartyKey, ReadonlySet<string>>;
};

/** Whether two workspaces' Make rows say the same: party by party, tick by tick. */
export function sameMakeRows(a: MakeRows, b: MakeRows): boolean {
	return sameTicksOf(a.given, b.given) && sameTicksOf(a.withheld, b.withheld);
}

/** Whether two maps of each party's ticks hold the same parties with the same ticks. */
function sameTicksOf(
	a: ReadonlyMap<PartyKey, ReadonlySet<string>>,
	b: ReadonlyMap<PartyKey, ReadonlySet<string>>,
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
 * What a caller counted as `counted` may make in a workspace of workspace kind `here` whose own rows are `rows` (the
 * file's head): a Make tick of a counted party given and not withheld from that party, none withheld from their named
 * party (by every route) and, for an agent, none vetoed on the Agents row; a Guests group's route (its given Make rows
 * and `guests`, the workspace kind's guests defaults, less what its rows withhold) only for kinds Everyone may make
 * here (after Everyone's withholdings).
 */
export function makesOf(
	rows: MakeRows,
	counted: Counted,
	maker: Maker,
	here: KindName,
	catalog: MakeCatalog,
	guests: readonly string[],
): Makes {
	const takenFromNamed = counted.named === undefined ? undefined : rows.withheld.get(counted.named);
	const vetoed = counted.agent ? rows.withheld.get(AGENTS) : undefined;
	const everyone = rows.given.get(EVERYONE);
	const everyoneWithheld = rows.withheld.get(EVERYONE);
	const guestGroups = counted.guests;
	// Built once a call, for a guest only.
	const guestDefaults = guestGroups.length === 0 ? NO_DEFAULTS : new Set(guests);
	const everyoneMakes = (kind: CatalogKind) =>
		everyone !== undefined &&
		covers(everyone, kind) &&
		(everyoneWithheld === undefined || !covers(everyoneWithheld, kind));
	// Per kind: a Guests group's route covers it (a default or its own row, not withheld on its row), capped by
	// Everyone.
	const guestsMake = (kind: CatalogKind) =>
		guestGroups.some((group) => {
			const withheld = rows.withheld.get(group);
			if (withheld !== undefined && covers(withheld, kind)) return false;
			const given = rows.given.get(group);
			return covers(guestDefaults, kind) || (given !== undefined && covers(given, kind));
		}) && everyoneMakes(kind);
	return offerOf(catalog, here, maker, (kind) => {
		if (takenFromNamed !== undefined && covers(takenFromNamed, kind)) return false;
		if (vetoed !== undefined && covers(vetoed, kind)) return false;
		if (guestsMake(kind)) return true;
		for (const party of counted.plain) {
			const given = rows.given.get(party);
			if (given === undefined || !covers(given, kind)) continue;
			const withheld = rows.withheld.get(party);
			if (withheld === undefined || !covers(withheld, kind)) return true;
		}
		return false;
	});
}

/**
 * What an owner may make in a workspace of workspace kind `here` (every kind the ceiling admits for people), less what
 * their person's Make rows there withhold (`taken`: the owner route withheld like anyone's).
 */
export function ownerMakesOf(catalog: MakeCatalog, here: KindName, taken: ReadonlySet<string> | undefined): Makes {
	const all = catalog.ownerMakes(here);
	if (taken === undefined) return all;
	const offered = new Set(all);
	return catalog.kinds.filter((kind) => offered.has(kind.name) && !covers(taken, kind)).map(({ name }) => name);
}

/** Whether one of `ticks` covers `kind`: every kind, the kind itself, or its interface. */
function covers(ticks: ReadonlySet<string>, kind: CatalogKind): boolean {
	const interfaceTick = kind.kind === "thing" ? kind.interfaceTick : undefined;
	return ticks.has(MAKE_ANY) || ticks.has(kind.tick) || (interfaceTick !== undefined && ticks.has(interfaceTick));
}

/** The kinds `offered` names within the ceiling for `maker` in a workspace of workspace kind `here`, as `Makes`. */
function offerOf(catalog: MakeCatalog, here: KindName, maker: Maker, offered: (kind: CatalogKind) => boolean): Makes {
	// A workspace whose kind no plugin registers may be a leaf: it holds no workspaces (as the tree's write says).
	const holdsWorkspaces = catalog.workspaceKind(here)?.leaf === false;
	const makes: KindName[] = [];
	for (const kind of catalog.kinds) {
		if (!admits(kind.makers, maker) || (maker === "agent" && !kind.agents)) continue;
		if (kind.kind === "workspace") {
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

/** Whether two catalogs say the same of what `makes` reads: field by field. */
export function sameCatalog(a: MakeCatalog, b: MakeCatalog): boolean {
	if (a.kinds.length !== b.kinds.length) return false;
	for (let i = 0; i < a.kinds.length; i++) {
		const x = a.kinds[i]!;
		const y = b.kinds[i]!;
		if (x.name !== y.name || x.makers !== y.makers || x.agents !== y.agents) return false;
		if (x.kind === "thing") {
			if (y.kind !== "thing" || x.interfaceTick !== y.interfaceTick) return false;
			continue;
		}
		if (y.kind !== "workspace") return false;
		const p = x.workspace;
		const q = y.workspace;
		if (p.leaf !== q.leaf || p.agent !== q.agent || !sameList(p.madeIn, q.madeIn)) return false;
		if (!sameList(p.guests, q.guests)) return false;
	}
	return true;
}

/** Whether two optional lists of names are the same, name by name. */
function sameList<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
	if (a === undefined || b === undefined) return a === b;
	return a.length === b.length && a.every((name, i) => name === b[i]);
}

/** Whether two `Makes` say the same, name by name. */
export function sameMakes(a: Makes, b: Makes): boolean {
	return a === b || sameList(a, b);
}
