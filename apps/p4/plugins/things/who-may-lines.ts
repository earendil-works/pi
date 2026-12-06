// Who may on the server (target §11; ERNDL-1247 §3): what `WhoMay` shows one viewer of a thing's (or a workspace's own)
// table in a workspace, from the World's access rules over its caches: whether they are admitted (let in on the thing,
// or on the workspace itself present; or holding Manage ticks there while the thing is available there), its columns
// (the kind's ticks; on a workspace also its Make grants: `@make:*`, each registered interface's, each registered
// kind's, and each `@make:` row stored there of a name nobody registers now), and its lines: Everyone here and Agents,
// then the parties present there (persons hidden there left out) and those a row of the thing names (there, or where
// it is linked above and between), as asked by the object's params; a viewer who sees no people there (a guest) gets
// the fixed lines and their own.
//
// A cell is computed from the rules as any answer is: `local` its manual row there; `effective` whether the party has
// the tick after every route (a person or a named agent: their own answer, the owner rule included; Everyone here or a
// group: its own ticks there; the Agents party: what every session's agents get, the one function `Gives(AGENTS)`
// answers by), with every tick its ticks give (Chord's ticks giving ticks: Moderate giving Publish puts Publish in
// effect), or for a Make grant what the party may make; `others` the same with the cell's own row left out (only a
// cell with one differs). What a click may write (`next`) is the cycle none → given → withheld from after `local`, for
// a viewer with Manage ticks, `given` left out where it can't take effect (below the link, vetoed for agents, a
// management tick on the Agents row, on a Guests group's line a tick Everyone here doesn't have in effect: its route is
// capped by Everyone's), nothing where no row may be written (an owner's Manage ticks, locked; a group outside its
// manager's subtree), only the removal of a stored Make grant of a kind nobody registers now. A Guests group's line
// reads its capped route (`guestRoute`): its kind's guest defaults show as inherited ("A guest's default"). A switch
// turns a cell (`canTurn`) only where the write it makes changes the effect: a tick another tick gives stays in effect
// withheld here. `reason` says why nothing is offered, or which route a tick in
// effect comes by (inherited, or withheld here and still given: "given by Moderate").
//
// A line is computed once with the routes as they stand; a cell with a row of its own, or a write it might make, reads
// the thing's grants with only its party's entries of its tick read anew from that party's rows of that tick (a row
// changes nothing else; no copy of the rest): a table reads its rows once, not once per cell. A patch of a line (a
// label, a person's groups) reads it over the table its list's last whole computation prepared (`whoMayList`).

import {
	type KindName,
	type MessageData,
	type PartyKey,
	type PersonId,
	type ThingId,
	type ThingOrWorkspaceId,
	ticksOf,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Who } from "./access-rules.ts";
import type { Asker } from "./callers.ts";
import { AGENTS, EVERYONE, NO_KIND, type Party, partyOf, type TickFor } from "./contract.ts";
import { type KindInfo, tickFor } from "./kind.ts";
import { labelOf } from "./labels.ts";
import { type Here, hereOf, type ListReads } from "./list-rows.ts";
import { isMakeTick, MAKE_ANY, type MakeRows, type Maker, makesOf, makeTick, makeTickTarget } from "./makes.ts";
import { messages } from "./messages.ts";
import { type Placement, placementOf } from "./placement.ts";
import {
	type Answer,
	audienceOf,
	type Counted,
	effectiveTicks,
	guestRoute,
	isNamedParty,
	NO_GUEST_GROUPS,
	type OwnHere,
	ownHereOf,
	seesPeople,
	type ThingHere,
	type TickEntry,
	thingHereOf,
} from "./rules.ts";
import { NO_PARENT } from "./tables.ts";
import { type Cell, type CellValue, type Column, type Line, toggled } from "./who-may.ts";
import { isManagementTick } from "./workspace.ts";
import type { Computed } from "./world-rows.ts";

/**
 * A Who may table as its object names it: of `thing` (the workspace's own when it is `workspace`) in `workspace`, for
 * `asker`, with the lines of persons, groups and named agents each as asked (Everyone here and Agents always).
 */
export type WhoMaySource = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingOrWorkspaceId;
	readonly asker: Asker;
	readonly persons: boolean;
	readonly groups: boolean;
	readonly agents: boolean;
};

/** What `WhoMay` admits and shows besides its lines: denied, or its columns. */
export type WhoMayHead = { readonly kind: "denied" } | { readonly kind: "ready"; readonly ticks: Column[] };

/** Whether `source`'s viewer is admitted to its table, and its columns (see the file's head). */
export function whoMayHead(r: ListReads, source: WhoMaySource): WhoMayHead {
	const table = tableOf(r, source);
	return table === undefined ? DENIED : { kind: "ready", ticks: table.columns.map(({ column }) => column) };
}

const DENIED: WhoMayHead = { kind: "denied" };

/**
 * `source`'s lines for its viewer, each with a cell per column whose audience covers its party (none: denied), and a
 * party's line by key over the same table: a patch (a label, a person's groups: nothing the table read) computes that
 * line alone, reading no other party's rows.
 */
export function whoMayList(r: ListReads, source: WhoMaySource): Computed<Line> {
	const table = tableOf(r, source);
	if (table === undefined) return { rows: [], rowOf: () => undefined };
	const lines: Line[] = [];
	for (const [key, party] of partiesOf(table)) {
		const line = lineOf(table, key, party);
		if (line !== undefined) lines.push(line);
	}
	return {
		rows: lines,
		rowOf: (key) => {
			// A Who may table is keyed by party keys.
			const party = partyIn(table, key as PartyKey);
			return party === undefined ? undefined : lineOf(table, key as PartyKey, party);
		},
	};
}

/** A column as a table computes its cells: what the page gets, whom its cells are for, and a Make grant's kind. */
type TableColumn = {
	readonly column: Column;
	readonly for: TickFor;
	/** A Make grant of one kind: whether that kind gives agents a tick (the agents' Make ceiling). */
	readonly agents: boolean;
	readonly grant: Grant;
};

/**
 * What a column's cell says a party may do: a tick; make one kind; make every kind a grant covers (`@make:*`, an
 * interface's); or nothing, a stored Make grant of a name nobody registers now (it can only be taken out: `setTick`
 * refuses the rest).
 */
type Grant =
	| { readonly kind: "tick" }
	| { readonly kind: "kind"; readonly name: KindName }
	| { readonly kind: "kinds"; readonly name: KindName }
	| { readonly kind: "retired" };

const TICK: Grant = { kind: "tick" };
const RETIRED: Grant = { kind: "retired" };

/** One table as its cells read it (see `tableOf`). */
type Table = {
	readonly r: ListReads;
	readonly source: WhoMaySource;
	/** The viewer in the workspace. */
	readonly here: Here;
	/** Whether the table is the workspace's own (its own thing's). */
	readonly own: boolean;
	/** The workspace's kind: what a Make grant's kinds are made in. */
	readonly kind: KindName;
	/** What the thing gives there now (its own thing's, for the workspace). */
	readonly given: ThingHere | OwnHere;
	/** Whether the thing is linked there (the workspace's own always is): else ticks can only be withheld there. */
	readonly linked: boolean;
	/** What the thing gives in the workspace above (unless linked here): what a cell's routes start from. */
	readonly above: ThingHere | undefined;
	readonly columns: readonly TableColumn[];
	/**
	 * The tick rows written there on the thing by party and tick (what a cell's own row, or a write it simulates,
	 * changes: only that tick's entries of its party), and its manual ones by party and tick: read once.
	 */
	readonly rows: ReadonlyMap<PartyKey, ReadonlyMap<string, readonly TickEntry[]>>;
	readonly manual: ReadonlyMap<PartyKey, ReadonlyMap<string, TickEntry>>;
	/** The rows where it is linked by party (the same rows when linked there): an inherited tick's route. */
	readonly linkRows: ReadonlyMap<PartyKey, readonly TickEntry[]>;
	/** The parties a row names, there or where it is linked above and between: each gets a line. */
	readonly named: ReadonlyMap<PartyKey, Party>;
	/** Whether the viewer holds Manage ticks there: only then a click is offered. */
	readonly manages: boolean;
	readonly depths: ReadonlyMap<WorkspaceId, number>;
	/** Each maker's Make grant kinds by the grant's `of` (see `kindsOfGrant`), computed once a table. */
	readonly grants: Map<Maker, Map<KindName, readonly KindName[]>>;
};

/** `source`'s table for its viewer, or `undefined` when they are not admitted to it (see the file's head). */
function tableOf(r: ListReads, source: WhoMaySource): Table | undefined {
	const { workspace, thing, asker } = source;
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return undefined;
	const own = thing === workspace;
	// Not the workspace's own: a thing's id.
	const given = own ? here.access.own : here.access.things.get(thing as ThingId);
	if (given === undefined) return undefined;
	const manages = here.own.ticks.includes("manageTicks");
	if (!manages && !own && r.rules.answer(workspace, thing, asker) === undefined) return undefined;
	const info = r.kinds().info(given.kind);
	const linked = own || given.at === workspace;
	const line = r.c.workspaces.get({ workspace })!;
	const rows = r.rules.ticksAt(workspace, thing);
	const named = new Map<PartyKey, Party>();
	const name = (entries: readonly TickEntry[]) => {
		for (const { partyKey, who } of entries) named.set(partyKey, who);
	};
	name(rows);
	// The rows on the thing from where it is linked down to here: each names a party a route of its cells passes.
	let linkRows = rows;
	for (let at = line.parent; !linked && at !== NO_PARENT; ) {
		const above = r.rules.ticksAt(at, thing);
		name(above);
		if (at === given.at) {
			linkRows = above;
			break;
		}
		at = r.c.workspaces.get({ workspace: at })!.parent;
	}
	return {
		r,
		source,
		here,
		own,
		kind: line.kind,
		given,
		linked,
		above: linked ? undefined : r.rules.accessOf(line.parent).things.get(thing as ThingId),
		columns: info === undefined ? [] : columnsOf(r, info, own, rows),
		rows: byPartyAndTick(rows),
		manual: manualOf(rows),
		linkRows: byParty(linkRows),
		named,
		manages,
		depths: r.rules.depths(workspace),
		grants: new Map(),
	};
}

/** `rows` by party. */
function byParty(rows: readonly TickEntry[]): ReadonlyMap<PartyKey, readonly TickEntry[]> {
	const by = new Map<PartyKey, TickEntry[]>();
	for (const row of rows) {
		const of = by.get(row.partyKey);
		if (of === undefined) by.set(row.partyKey, [row]);
		else of.push(row);
	}
	return by;
}

/** `rows` by party and tick. */
function byPartyAndTick(rows: readonly TickEntry[]): ReadonlyMap<PartyKey, ReadonlyMap<string, readonly TickEntry[]>> {
	const by = new Map<PartyKey, Map<string, TickEntry[]>>();
	for (const row of rows) {
		const of = by.get(row.partyKey) ?? new Map<string, TickEntry[]>();
		by.set(row.partyKey, of);
		const at = of.get(row.tick);
		if (at === undefined) of.set(row.tick, [row]);
		else at.push(row);
	}
	return by;
}

/** The manual rows among `rows`, by party and tick (one per cell). */
function manualOf(rows: readonly TickEntry[]): ReadonlyMap<PartyKey, ReadonlyMap<string, TickEntry>> {
	const by = new Map<PartyKey, Map<string, TickEntry>>();
	for (const row of rows) {
		if (row.source.kind !== "manual") continue;
		const of = by.get(row.partyKey) ?? new Map<string, TickEntry>();
		by.set(row.partyKey, of.set(row.tick, row));
	}
	return by;
}

/**
 * The columns of a table of a thing of kind `info`: its ticks (the things layer's: each with whom it is for); on a
 * workspace (`own`) also its Make grants, `@make:*` first, then each registered interface's, each registered kind's
 * whose makers admit anyone (by name), and each stored `@make:` row's (among `rows`) of a name nobody registers now.
 */
function columnsOf(r: ListReads, info: KindInfo, own: boolean, rows: readonly TickEntry[]): TableColumn[] {
	const columns: TableColumn[] = [];
	for (const { name, label } of ticksOf(info.contract)) {
		const forWhom = tickFor(info, name);
		// Every tick of a registered kind has a label (`checkKind`); a tick without `for` is internal (`make`).
		if (forWhom !== undefined) {
			const column: Column = { kind: "tick", name, label: label!, for: forWhom };
			columns.push({ column, for: forWhom, agents: true, grant: TICK });
		}
	}
	if (!own) return columns;
	const make = (name: string, makes: KindName, forWhom: TickFor, agents: boolean, grant: Grant) =>
		columns.push({ column: { kind: "make", name, makes }, for: forWhom, agents, grant });
	make(MAKE_ANY, NO_KIND, "all", true, { kind: "kinds", name: NO_KIND });
	const named = new Set<string>([MAKE_ANY]);
	for (const face of r.kinds().interfaces) {
		named.add(makeTick({ name: face }));
		make(makeTick({ name: face }), face, "all", true, { kind: "kinds", name: face });
	}
	for (const kind of r.rules.catalog().kinds) {
		const tick = makeTick(kind);
		named.add(tick);
		if (kind.makers === "plugin") continue;
		const forWhom = kind.makers === "anyone" ? "all" : "people";
		make(tick, kind.name, forWhom, kind.agents, { kind: "kind", name: kind.name });
	}
	const stored = new Map<string, KindName>();
	for (const { tick } of rows) {
		if (!isMakeTick(tick) || named.has(tick)) continue;
		const target = makeTickTarget(tick);
		stored.set(tick, target.kind === "name" ? target.name : NO_KIND);
	}
	for (const tick of [...stored.keys()].sort()) make(tick, stored.get(tick)!, "all", true, RETIRED);
	return columns;
}

/**
 * The parties with a line, by key: Everyone here and Agents; for a viewer who sees people there the named parties
 * present (not hidden) and those a row of the thing names there or where it is linked above and between, each kind as
 * asked; for one who doesn't (a guest) their own person.
 */
function partiesOf(table: Table): Map<PartyKey, Party> {
	const { here } = table;
	const parties = new Map<PartyKey, Party>(FIXED_LINES);
	if (!seesPeopleThere(table)) {
		const own = here.who.personKey;
		if (own !== undefined && asked(table, own)) parties.set(own, partyOf(own));
		return parties;
	}
	for (const key of here.access.present) {
		if (!here.access.hidden.has(key) && asked(table, key)) parties.set(key, partyOf(key));
	}
	for (const [key, party] of table.named) if (asked(table, key)) parties.set(key, party);
	return parties;
}

/** Party `key`'s party when it has a line (see `partiesOf`), by key. */
function partyIn(table: Table, key: PartyKey): Party | undefined {
	const fixed = FIXED_LINES.get(key);
	if (fixed !== undefined) return fixed;
	if (!asked(table, key)) return undefined;
	const { here } = table;
	if (!seesPeopleThere(table)) return key === here.who.personKey ? partyOf(key) : undefined;
	if (here.access.present.has(key) && !here.access.hidden.has(key)) return partyOf(key);
	return table.named.get(key);
}

/** Everyone here's and the Agents' lines, always there. */
const FIXED_LINES: ReadonlyMap<PartyKey, Party> = new Map<PartyKey, Party>([
	[EVERYONE, { kind: "everyone" }],
	[AGENTS, { kind: "agents" }],
]);

/** Whether the viewer sees people there (more than a guest; an owner always). */
function seesPeopleThere(table: Table): boolean {
	return table.here.who.everything || seesPeople(table.here.counted);
}

/** Whether a line of named party `key` is asked for: its kind's flag (persons, groups, named agents). */
function asked(table: Table, key: PartyKey): boolean {
	if (!isNamedParty(key)) return false;
	const party = partyOf(key);
	switch (party.kind) {
		case "person":
			return table.source.persons;
		case "group":
			return table.source.groups;
		case "agent":
			return table.source.agents;
		default:
			return false;
	}
}

/**
 * One party as its cells read it: its key and party, for a person or a named agent whom they count as there, where it
 * stands there (`placementOf`: a group outside its manager's subtree gets no row), and for a Guests group usable there
 * what its route starts from and is capped by (`guests`, read once per line).
 */
type LineParty = {
	readonly key: PartyKey;
	readonly party: Party;
	readonly who: Who | undefined;
	readonly counted: Counted | undefined;
	/** Who makes as the party (a Make grant's kinds). */
	readonly maker: Maker;
	readonly placed: Placement["kind"];
	readonly guests: GuestsLine | undefined;
};

/** A Guests group's line's route: its kind's guest defaults (`guestDefaultsOf`), capped by Everyone here's effect. */
type GuestsLine = { readonly defaults: readonly string[]; readonly cap: Effect };

/** Everyone here's line as a Guests line's cap reads it. */
const EVERYONE_LINE: LineParty = {
	key: EVERYONE,
	party: { kind: "everyone" },
	who: undefined,
	counted: undefined,
	maker: "person",
	placed: "free",
	guests: undefined,
};

/** Party `key`'s line (`undefined`: a named party that is gone). */
function lineOf(table: Table, key: PartyKey, party: Party): Line | undefined {
	const { r, here } = table;
	const label = FIXED_LINES.has(key) ? FIXED : labelOf(r, party, here.who);
	if (label === undefined) return undefined;
	const who =
		party.kind === "person" || party.kind === "agent" || party.kind === "agents"
			? r.rules.who(askerOf(party))
			: undefined;
	const counted = who === undefined ? undefined : r.rules.counted(here.access, who);
	const audience = audienceOf(party.kind);
	const placed = placementOf(r.c, table.source.workspace, party).kind;
	const maker = audience === "agents" ? "agent" : "person";
	const guests =
		placed === "guests"
			? { defaults: guestDefaultsOf(table), cap: effectOf(table, table.given, EVERYONE_LINE) }
			: undefined;
	const line: LineParty = { key, party, who, counted, maker, placed, guests };
	// The line's routes as they stand, shared by its cells: a cell with a row of its own reads its own without it.
	const effect = effectOf(table, table.given, line);
	const cells: Record<string, Cell> = {};
	for (const column of table.columns) {
		if (column.for !== "all" && column.for !== audience) continue;
		if (audience === "agents" && !column.agents) continue;
		cells[column.column.name] = cellOf(table, line, column, effect);
	}
	return {
		party,
		partyKey: key,
		rank: party.kind === "everyone" ? 0 : party.kind === "agents" ? 1 : 2,
		label: label.label,
		unnamed: label.unnamed,
		sort: label.sort,
		cells,
	};
}

/** A fixed line's label: none (the page words Everyone here and Agents). */
const FIXED = { label: "", unnamed: false, sort: "" } as const;

/** The asker a person's, a named agent's or the Agents' line is evaluated as. */
function askerOf(party: Party): Asker {
	switch (party.kind) {
		case "person":
			return { kind: "person", person: party.person };
		case "agent":
			return { kind: "agent", session: party.session };
		default:
			return { kind: "agents" };
	}
}

/**
 * What a line's party has where the thing gives some value: its ticks as its routes give them (`direct`: Everyone
 * here's and a group's own; a person's, a named agent's and the Agents' their answer, the owner rule and the Agents
 * veto included), the same with every tick each gives (`ticks`, what it may do), and on a workspace's own table what
 * it may make there.
 */
type Effect = {
	readonly direct: ReadonlySet<string>;
	readonly ticks: ReadonlySet<string>;
	readonly makes: ReadonlySet<string>;
};

/** `line`'s effect where the thing gives `given` (see `Effect`; a Guests group's its capped route). */
function effectOf(table: Table, given: ThingHere | OwnHere, line: LineParty): Effect {
	const kinds = table.r.kinds();
	if (line.who === undefined) {
		const { guests } = line;
		// A Guests group's capped route: Everyone's effect is the line's own (a cell's write never changes Everyone's).
		const direct =
			guests === undefined
				? (given.ticks.get(line.key) ?? NONE)
				: guestRoute(given, line.key, guests.defaults, guests.cap.ticks);
		const parties = [line.key];
		const counted = {
			parties,
			plain: guests === undefined ? parties : NO_GUEST_GROUPS,
			named: undefined,
			guests: guests === undefined ? NO_GUEST_GROUPS : parties,
			agent: false,
		};
		const makes = table.own
			? new Set(
					makesOf(
						(given as OwnHere).make,
						counted,
						"person",
						table.kind,
						table.r.rules.catalog(),
						guests?.defaults ?? NO_GUESTS,
					),
				)
			: NONE;
		return { direct, ticks: effectiveTicks(given.kind, direct, kinds), makes };
	}
	const answer = answerOf(table, given, line);
	const direct = answer === undefined ? NONE : new Set(answer.ticks);
	const makes = table.own && answer?.makes !== undefined ? new Set(answer.makes) : NONE;
	return { direct, ticks: effectiveTicks(given.kind, direct, kinds), makes };
}

const NONE: ReadonlySet<string> = new Set();
const NO_GUESTS: readonly string[] = [];

/**
 * What a Guests group starts with in this table: its kind's guest defaults, or on a workspace's own table its workspace
 * kind's (its workspace and Make ticks).
 */
function guestDefaultsOf(table: Table): readonly string[] {
	if (table.own) return table.r.rules.catalog().workspaceKind(table.kind)?.guests ?? NO_GUESTS;
	return table.r.kinds().guestsOf(table.given.kind);
}

/** `line`'s answer where the thing gives `given` (a person, a named agent, the Agents party). */
function answerOf(table: Table, given: ThingHere | OwnHere, line: LineParty): Answer | undefined {
	const { r, source, here } = table;
	const who = line.who!;
	const counted = line.counted!;
	// A workspace's own table: what its own thing gives is an `OwnHere`.
	if (table.own) return r.rules.ownAnswer(source.workspace, { ...here.access, own: given as OwnHere }, who, counted);
	return r.rules.thingAnswer(source.thing, given, table.depths, who, counted, r.kinds());
}

/** One cell (see the file's head), `effect` its line's as the thing stands. */
function cellOf(table: Table, line: LineParty, tableColumn: TableColumn, effect: Effect): Cell {
	const { column } = tableColumn;
	const tick = column.name;
	const manual = table.manual.get(line.key)?.get(tick);
	const local: CellValue = manual === undefined ? "none" : manual.gives ? "given" : "withheld";
	const effective = inEffect(table, effect, line, tableColumn);
	const rows = table.rows.get(line.key)?.get(tick) ?? NO_ROWS;
	const others = rows.filter((row) => row !== manual);
	const without = manual === undefined ? table.given : givenWith(table, line.key, tick, others);
	const othersGive =
		manual === undefined ? effective : inEffect(table, effectOf(table, without, line), line, tableColumn);
	const locked =
		table.own && tick === "manageTicks" && line.party.kind === "person" && isOwner(table, line.party.person);
	const look = locked
		? "locked"
		: local === "given"
			? "given"
			: local === "withheld"
				? "withheld"
				: othersGive
					? "inherited"
					: "empty";
	const offer = offerOf(table, line, tableColumn, local, without, locked);
	const cell = { local, effective, others: othersGive };
	// What a write of `value` makes of the cell's effect: a switch turns it only where its write changes the effect.
	const after = (value: CellValue): boolean => {
		if (value === local) return effective;
		if (value === "none") return othersGive;
		const written = givenWith(table, line.key, tick, [...others, manualRow(table, line, tick, value === "given")]);
		return inEffect(table, effectOf(table, written, line), line, tableColumn);
	};
	const turns = (on: boolean) => {
		const value = toggled(cell, on);
		return effective !== on && offer.next.includes(value) && after(value) === on;
	};
	const canTurn = { on: turns(true), off: turns(false) };
	// Why: the block, else the route by which an inherited tick, or one withheld here, still takes effect.
	const reason =
		offer.reason ?? (effective && local !== "given" ? routeOf(table, line, tableColumn, effect) : undefined);
	return { ...cell, look, next: offer.next, canTurn, ...(reason === undefined ? {} : { reason }) };
}

const NO_ROWS: readonly TickEntry[] = [];

/** The manual row a write of `line`'s `tick` would make, giving it or withholding it (`gives`). */
function manualRow(table: Table, line: LineParty, tick: string, gives: boolean): TickEntry {
	const { thing } = table.source;
	return {
		thing,
		partyKey: line.key,
		who: line.party,
		source: MANUAL,
		audience: audienceOf(line.party.kind),
		tick,
		gives,
	};
}

const MANUAL = { kind: "manual" } as const;

/** Whether `person` has the owner flag. */
function isOwner(table: Table, person: PersonId): boolean {
	return table.r.c.persons.get({ person })?.owner === 1;
}

/**
 * What the thing gives there with party `key`'s rows of tick `tick` there being `rows` (its own left out, or a write
 * simulated): a row changes only its own tick of its party (its grant, what it takes from a named party, the Agents
 * row's veto), so only that tick's entries are read anew from `rows`, every other tick and party as the table has them,
 * with no copy of the rest.
 */
function givenWith(table: Table, key: PartyKey, tick: string, rows: readonly TickEntry[]): ThingHere | OwnHere {
	const kinds = table.r.kinds();
	const { workspace } = table.source;
	if (table.own) {
		const own = table.given as OwnHere;
		const partial = ownHereOf(workspace, rows, kinds);
		const make: MakeRows = {
			given: withTickOf(own.make.given, key, tick, partial.make.given.get(key)),
			withheld: withTickOf(own.make.withheld, key, tick, partial.make.withheld.get(key)),
		};
		return { ...withTick(own, key, tick, partial), make };
	}
	const above = table.above === undefined ? undefined : onlyTick(table.above, key, tick);
	return withTick(table.given, key, tick, thingHereOf(above, table.given.kind, workspace, rows, kinds));
}

/**
 * `given` with party `key`'s entries of tick `tick` (its grant, what is taken from it, what its group row withholds,
 * the Agents row's veto) as `partial` has them, computed from that tick's rows alone.
 */
function withTick<T extends ThingHere>(given: T, key: PartyKey, tick: string, partial: ThingHere): T {
	return {
		...given,
		ticks: withTickOf(given.ticks, key, tick, partial.ticks.get(key)),
		takenFromNamed: withTickOf(given.takenFromNamed, key, tick, partial.takenFromNamed.get(key)),
		// What a group's row withholds: a Guests group's ✕ takes a default away (a default is no row).
		groupsWithheld: withTickOf(given.groupsWithheld, key, tick, partial.groupsWithheld.get(key)),
		// Only the Agents row's rows veto (`withheld` of rules.ts).
		vetoed: key === AGENTS ? withName(given.vetoed, tick, partial.vetoed.has(tick)) : given.vetoed,
	};
}

/** `map` with key `key`'s set holding `tick` exactly when `partial` does (`undefined`: none), never copied whole. */
function withTickOf(
	map: ReadonlyMap<PartyKey, ReadonlySet<string>>,
	key: PartyKey,
	tick: string,
	partial: ReadonlySet<string> | undefined,
): ReadonlyMap<PartyKey, ReadonlySet<string>> {
	const before = map.get(key) ?? NONE;
	const after = withName(before, tick, partial?.has(tick) === true);
	if (after === before) return map;
	return new WithEntry(map, key, after.size === 0 ? undefined : after);
}

/** `names` holding `name` exactly when `has` says: `names` itself when it already does. */
function withName(names: ReadonlySet<string>, name: string, has: boolean): ReadonlySet<string> {
	if (names.has(name) === has) return names;
	const changed = new Set(names);
	if (has) changed.add(name);
	else changed.delete(name);
	return changed;
}

/** What comes down from above for party `key`'s tick `tick` alone: the start of that tick's computation. */
function onlyTick(above: ThingHere, key: PartyKey, tick: string): ThingHere {
	const one = (map: ReadonlyMap<PartyKey, ReadonlySet<string>>): ReadonlyMap<PartyKey, ReadonlySet<string>> =>
		map.get(key)?.has(tick) === true ? new Map([[key, new Set([tick])]]) : new Map();
	return {
		...above,
		ticks: one(above.ticks),
		takenFromNamed: one(above.takenFromNamed),
		groupsWithheld: one(above.groupsWithheld),
	};
}

/** A map read as `base` with key `key`'s entry replaced by `value` (`undefined`: none), never copied. */
class WithEntry<V> implements ReadonlyMap<PartyKey, V> {
	readonly #base: ReadonlyMap<PartyKey, V>;
	readonly #key: PartyKey;
	readonly #value: V | undefined;

	constructor(base: ReadonlyMap<PartyKey, V>, key: PartyKey, value: V | undefined) {
		this.#base = base;
		this.#key = key;
		this.#value = value;
	}

	get size(): number {
		return this.#base.size - (this.#base.has(this.#key) ? 1 : 0) + (this.#value === undefined ? 0 : 1);
	}

	get(key: PartyKey): V | undefined {
		return key === this.#key ? this.#value : this.#base.get(key);
	}

	has(key: PartyKey): boolean {
		return key === this.#key ? this.#value !== undefined : this.#base.has(key);
	}

	*entries(): MapIterator<[PartyKey, V]> {
		for (const entry of this.#base) if (entry[0] !== this.#key) yield entry;
		if (this.#value !== undefined) yield [this.#key, this.#value];
	}

	*keys(): MapIterator<PartyKey> {
		for (const [key] of this.entries()) yield key;
	}

	*values(): MapIterator<V> {
		for (const [, value] of this.entries()) yield value;
	}

	forEach(callback: (value: V, key: PartyKey, map: ReadonlyMap<PartyKey, V>) => void): void {
		for (const [key, value] of this.entries()) callback(value, key, this);
	}

	[Symbol.iterator](): MapIterator<[PartyKey, V]> {
		return this.entries();
	}
}

/** Whether `column`'s tick (or Make grant) is in effect for `line`'s party with `effect`. */
function inEffect(table: Table, effect: Effect, line: LineParty, { column, grant }: TableColumn): boolean {
	switch (grant.kind) {
		case "tick":
			return effect.ticks.has(column.name);
		case "kind":
			return effect.makes.has(grant.name);
		case "kinds": {
			const kinds = kindsOfGrant(table, line.maker, grant.name);
			return kinds.length > 0 && kinds.every((name) => effect.makes.has(name));
		}
		case "retired":
			return false;
	}
}

/**
 * The kinds a Make grant of `of` covers for `maker` there (`""`: every kind the ceiling admits for it; an interface:
 * each such kind implementing it): what a party may make there must hold them all. Once per table, maker and grant.
 */
function kindsOfGrant(table: Table, maker: Maker, of: KindName): readonly KindName[] {
	let ofMaker = table.grants.get(maker);
	if (ofMaker === undefined) {
		ofMaker = new Map([[NO_KIND, coveredBy(table, maker)]]);
		table.grants.set(maker, ofMaker);
	}
	let kinds = ofMaker.get(of);
	if (kinds === undefined) {
		kinds = ofMaker.get(NO_KIND)!.filter((name) => table.r.kinds().interfaceOf(name) === of);
		ofMaker.set(of, kinds);
	}
	return kinds;
}

/** Every kind `maker` may make there under Make rows giving everyone `@make:*` (the ceiling's every kind). */
function coveredBy(table: Table, maker: Maker): readonly KindName[] {
	const parties = [EVERYONE];
	const counted = { parties, plain: parties, named: undefined, guests: NO_GUEST_GROUPS, agent: maker === "agent" };
	return makesOf(ALL_ROWS, counted, maker, table.kind, table.r.rules.catalog(), NO_GUESTS);
}

/** Make rows giving Everyone `@make:*`: what makes every kind the ceiling admits (a Make grant's kinds). */
const ALL_ROWS: MakeRows = { given: new Map([[EVERYONE, new Set([MAKE_ANY])]]), withheld: new Map() };

/**
 * What a click on a cell may write (`next`, the cycle's order from after `local`) and why something isn't offered:
 * nothing for a viewer without Manage ticks, an owner's Manage ticks (`locked`) and a group outside its manager's
 * subtree; only its removal for a Make grant nobody registers now; no `given` below the link, under the Agents' veto
 * (`without`: from the other rows here and above), for a management tick on the Agents row, or on a Guests group's line
 * where Everyone here doesn't have the tick (or Make grant) in effect (its cap: a ✓ there would change nothing).
 */
function offerOf(
	table: Table,
	line: LineParty,
	tableColumn: TableColumn,
	local: CellValue,
	without: ThingHere | OwnHere,
	locked: boolean,
): { readonly next: CellValue[]; readonly reason?: MessageData } {
	const { column, grant } = tableColumn;
	if (!table.manages) return { next: [], reason: messages.message("whoMayNeedsManage") };
	if (locked) return { next: [], reason: messages.message("ownerManageTicks") };
	if (grant.kind === "retired")
		return { next: local === "none" ? [] : ["none"], reason: messages.message("makeRetired") };
	if (line.placed === "outside") return { next: [], reason: messages.message("groupOutsideSubtree") };
	const tick = column.name;
	const agents = audienceOf(line.party.kind) === "agents";
	const noGiven = !table.linked
		? messages.message("belowLink")
		: agents && without.vetoed.has(tick)
			? messages.message("whoMayVetoed")
			: table.own && line.party.kind === "agents" && isManagementTick(tick)
				? messages.message("managementToNamed")
				: line.guests !== undefined && !inEffect(table, line.guests.cap, EVERYONE_LINE, tableColumn)
					? messages.message("guestsCapped")
					: undefined;
	const at = CYCLE.indexOf(local);
	const next = [CYCLE[(at + 1) % 3]!, CYCLE[(at + 2) % 3]!].filter(
		(value) => value !== "given" || noGiven === undefined,
	);
	return noGiven === undefined ? { next } : { next, reason: noGiven };
}

/** A click's cycle: none → given → withheld → none. */
const CYCLE: readonly CellValue[] = ["none", "given", "withheld"];

/**
 * Which route gives `line`'s party the tick (or Make grant) of `column` (in effect, its own row aside: inherited, or
 * withheld here yet given still), from its effect as the thing stands: a row of another source for it where the thing
 * is linked (its maker's, the kind's defaults, another source's), the owner rule, Everyone here, the Agents row, or one
 * of its groups; for a tick no route gives itself, a tick it holds that gives it ("given by Moderate").
 */
function routeOf(
	table: Table,
	line: LineParty,
	{ column, grant }: TableColumn,
	effect: Effect,
): MessageData | undefined {
	const tick = column.name;
	if (grant.kind !== "tick" || effect.direct.has(tick)) {
		const direct = directRouteOf(table, line, tick);
		if (direct !== undefined || grant.kind !== "tick") return direct;
	}
	for (const given of effect.direct) {
		if (given !== tick && table.r.kinds().givenBy(table.given.kind, given).has(tick)) {
			return messages.message("whoMayTick", given);
		}
	}
	return undefined;
}

/** The route of a tick `line`'s party holds itself (see `routeOf`); `undefined` when only the cell's row gives it. */
function directRouteOf(table: Table, line: LineParty, tick: string): MessageData | undefined {
	// The cell's own ✕ overrides every row of its party at the link (a default, a maker's): none of them is a route.
	const withheld = table.manual.get(line.key)?.get(tick)?.gives === false;
	for (const row of withheld ? NO_ROWS : (table.linkRows.get(line.key) ?? NO_ROWS)) {
		if (row.tick !== tick || !row.gives || row.source.kind === "manual") continue;
		switch (row.source.kind) {
			case "person":
			case "agent":
				return messages.message("whoMayMaker");
			case "plugin":
				return messages.message("whoMayDefault");
			default:
				return messages.message("whoMayOther");
		}
	}
	if (line.who?.everything === true) return messages.message("whoMayOwner");
	if (line.guests !== undefined && !withheld && line.guests.defaults.includes(tick))
		return messages.message("whoMayGuestDefault");
	const { counted } = line;
	if (counted === undefined) return undefined;
	const via = (partyKey: PartyKey) => table.given.ticks.get(partyKey)?.has(tick) === true;
	if (counted.parties.includes(EVERYONE) && via(EVERYONE)) return messages.message("whoMayEveryone");
	if (line.party.kind === "agent" && counted.parties.includes(AGENTS) && via(AGENTS)) {
		return messages.message("whoMayAgents");
	}
	for (const key of counted.parties) {
		const party = partyOf(key);
		if (party.kind !== "group" || !via(key)) continue;
		return messages.message("whoMayGroup", table.r.c.groups.get({ group: party.group })?.name ?? "");
	}
	return undefined;
}
