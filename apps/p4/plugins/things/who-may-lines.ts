// Who may on the server (target §11; ERNDL-1247 §3): what `WhoMay` shows one viewer of a thing's (or a workspace's own)
// table in a workspace, from the World's access rules over its caches: whether they are admitted (let in on the thing,
// or on the workspace itself present; or holding Manage ticks there while the thing is available there), its columns
// (the kind's ticks; on a workspace also its Make grants: `@make:*`, each registered interface's, each registered
// kind's, and each `@make:` row stored there of a name nobody registers now), and its lines: Everyone here and Agents,
// then the parties present there (persons hidden there left out) and those a row of the thing names (there, or where
// it is linked above and between), as asked by the object's params; a viewer who sees no people there (a guest) gets
// the fixed lines and their own.
//
// A cell is computed from the rules as any answer is: `local` its manual row there; `effective` the party's answer
// after every route (a person or a named agent: their own answer, the owner rule included; Everyone here or a group:
// its own ticks there; the Agents party: what every session's agents get, the one function `Gives(AGENTS)` answers by;
// a Make grant: what the party may make); `others` the same with the cell's own row left out (only a cell with one
// differs). What a click may write (`next`) is the cycle none → given → withheld from after `local`, for a viewer with
// Manage ticks, `given` left out where it can't take effect (below the link, vetoed for agents, a management tick on
// the Agents row), nothing where no row may be written (an owner's Manage ticks, locked; a workspace's Guests group; a
// group outside its manager's subtree); `reason` says why, or which route gives an inherited tick.

import { type MessageData, ticksOf } from "@earendil-works/p4/v1";
import type { Who } from "./access-rules.ts";
import type { Asker } from "./callers.ts";
import { AGENTS, EVERYONE, type Party, partyOf, type TickFor } from "./contract.ts";
import { type KindInfo, tickFor } from "./kind.ts";
import { type Here, hereOf, type ListReads, labelOf } from "./list-rows.ts";
import { isMakeTick, MAKE_ANY, type MakeRows, makesOf, makeTick, makeTickTarget } from "./makes.ts";
import { messages } from "./messages.ts";
import { placementOf } from "./placement.ts";
import {
	type Answer,
	type Counted,
	isNamedParty,
	type OwnHere,
	ownHereOf,
	seesPeople,
	type ThingHere,
	type TickEntry,
	thingHereOf,
} from "./rules.ts";
import { type Cell, type CellValue, type Column, type Line, toggled } from "./who-may.ts";
import { isManagementTick } from "./workspace.ts";

/**
 * A Who may table as its object names it: of `thing` (the workspace's own when it is `workspace`) in `workspace`, for
 * `asker`, with the lines of persons, groups and named agents each as asked (Everyone here and Agents always).
 */
export type WhoMaySource = {
	readonly workspace: string;
	readonly thing: string;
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

/** `source`'s lines for its viewer, each with a cell per column whose audience covers its party (none: denied). */
export function whoMayLines(r: ListReads, source: WhoMaySource): Line[] {
	const table = tableOf(r, source);
	if (table === undefined) return [];
	const lines: Line[] = [];
	for (const [key, party] of partiesOf(table)) {
		const line = lineOf(table, key, party);
		if (line !== undefined) lines.push(line);
	}
	return lines;
}

/** A column as a table computes its cells: what the page gets, whom its cells are for, and a Make grant's kind. */
type TableColumn = {
	readonly column: Column;
	readonly for: TickFor;
	/** A Make grant of one kind: whether that kind gives agents a tick (the agents' Make ceiling). */
	readonly agents: boolean;
};

/** One table as its cells read it (see `tableOf`). */
type Table = {
	readonly r: ListReads;
	readonly source: WhoMaySource;
	/** The viewer in the workspace. */
	readonly here: Here;
	/** Whether the table is the workspace's own (its own thing's). */
	readonly own: boolean;
	/** What the thing gives there now (its own thing's, for the workspace). */
	readonly given: ThingHere | OwnHere;
	/** Whether the thing is linked there (the workspace's own always is): else ticks can only be withheld there. */
	readonly linked: boolean;
	/** What the thing gives in the workspace above (unless linked here): what a cell's routes start from. */
	readonly above: ThingHere | undefined;
	readonly columns: readonly TableColumn[];
	/** Each tick of the kind with the ticks it gives, transitively. */
	readonly closure: ReadonlyMap<string, ReadonlySet<string>>;
	/** The tick rows written there on the thing, and where it is linked (the same rows when linked there). */
	readonly rows: readonly TickEntry[];
	readonly linkRows: readonly TickEntry[];
	/** Whether the viewer holds Manage ticks there: only then a click is offered. */
	readonly manages: boolean;
	readonly depths: ReadonlyMap<string, number>;
};

/** `source`'s table for its viewer, or `undefined` when they are not admitted to it (see the file's head). */
function tableOf(r: ListReads, source: WhoMaySource): Table | undefined {
	const { workspace, thing, asker } = source;
	const here = hereOf(r, workspace, asker);
	if (here === undefined) return undefined;
	const own = thing === workspace;
	const given = own ? here.access.own : here.access.things.get(thing);
	if (given === undefined) return undefined;
	const manages = here.own.ticks.includes("manageTicks");
	if (!manages && !own && r.rules.answer(workspace, thing, asker) === undefined) return undefined;
	const info = r.kinds().info(given.kind);
	const linked = own || given.at === workspace;
	const parent = r.c.workspaces.get({ workspace })!.parent;
	const rows = r.rules.ticksAt(workspace, thing);
	return {
		r,
		source,
		here,
		own,
		given,
		linked,
		above: linked ? undefined : r.rules.accessOf(parent).things.get(thing),
		columns: info === undefined ? [] : columnsOf(r, info, own, workspace),
		closure: info === undefined ? NO_CLOSURE : closureOf(info),
		rows,
		linkRows: linked ? rows : r.rules.ticksAt(given.at, thing),
		manages,
		depths: r.rules.depths(workspace),
	};
}

const NO_CLOSURE: ReadonlyMap<string, ReadonlySet<string>> = new Map();

/**
 * The columns of a table of a thing of kind `info`: its ticks (the things layer's: each with whom it is for); on a
 * workspace (`own`) also its Make grants, `@make:*` first, then each registered interface's, each registered kind's
 * whose makers admit anyone (by name), and each stored `@make:` row's of a name nobody registers now.
 */
function columnsOf(r: ListReads, info: KindInfo, own: boolean, workspace: string): TableColumn[] {
	const columns: TableColumn[] = [];
	for (const { name, label } of ticksOf(info.contract)) {
		const forWhom = tickFor(info, name);
		// Every tick of a registered kind has a label (`checkKind`); a tick without `for` is internal (`make`).
		if (forWhom !== undefined)
			columns.push({ column: { kind: "tick", name, label: label!, for: forWhom }, for: forWhom, agents: true });
	}
	if (!own) return columns;
	const make = (name: string, of: string, forWhom: TickFor, agents: boolean) =>
		columns.push({ column: { kind: "make", name, of }, for: forWhom, agents });
	make(MAKE_ANY, "", "all", true);
	const named = new Set<string>([MAKE_ANY]);
	for (const face of r.kinds().interfaces) {
		named.add(makeTick({ name: face }));
		make(makeTick({ name: face }), face, "all", true);
	}
	for (const kind of r.rules.catalog().kinds) {
		const tick = makeTick(kind);
		named.add(tick);
		if (kind.makers === "plugin") continue;
		make(tick, kind.name, kind.makers === "anyone" ? "all" : "people", kind.agents);
	}
	const stored = new Map<string, string>();
	for (const { tick } of r.rules.ticksAt(workspace, workspace)) {
		if (!isMakeTick(tick) || named.has(tick)) continue;
		const target = makeTickTarget(tick);
		stored.set(tick, target.kind === "name" ? target.name : "");
	}
	for (const tick of [...stored.keys()].sort()) make(tick, stored.get(tick)!, "all", true);
	return columns;
}

/** Each tick of `info`'s contract with every tick it gives, directly or through another (Chord's ticks giving ticks). */
function closureOf(info: KindInfo): ReadonlyMap<string, ReadonlySet<string>> {
	const ticks = ticksOf(info.contract);
	const direct = new Map(
		ticks.map(({ name, gives }) => [name, gives.filter((member) => tickFor(info, member) !== undefined)]),
	);
	const closure = new Map<string, ReadonlySet<string>>();
	for (const { name } of ticks) {
		const reached = new Set<string>();
		const walk = (tick: string) => {
			for (const next of direct.get(tick) ?? []) {
				if (reached.has(next)) continue;
				reached.add(next);
				walk(next);
			}
		};
		walk(name);
		closure.set(name, reached);
	}
	return closure;
}

/**
 * The parties with a line, by key: Everyone here and Agents; for a viewer who sees people there the named parties
 * present (not hidden) and those a row of the thing names there or where it is linked above and between, each kind as
 * asked; for one who doesn't (a guest) their own person.
 */
function partiesOf(table: Table): Map<string, Party> {
	const { r, source, here } = table;
	const parties = new Map<string, Party>([
		[EVERYONE, { kind: "everyone" }],
		[AGENTS, { kind: "agents" }],
	]);
	const asked = (key: string) =>
		isNamedParty(key) &&
		(key.startsWith("person/") ? source.persons : key.startsWith("group/") ? source.groups : source.agents);
	if (!here.who.everything && !seesPeople(here.counted)) {
		const own = here.who.personKey;
		if (own !== undefined && asked(own)) parties.set(own, partyOf(own));
		return parties;
	}
	for (const key of here.access.present) {
		if (!here.access.hidden.has(key) && asked(key)) parties.set(key, partyOf(key));
	}
	const named = (rows: readonly TickEntry[]) => {
		for (const { party, who } of rows) if (asked(party)) parties.set(party, who);
	};
	named(table.rows);
	if (table.linked) return parties;
	// The rows on the thing from where it is linked down to here: each names a party a route of its cells passes.
	for (let at = r.c.workspaces.get({ workspace: source.workspace })!.parent; at !== ""; ) {
		named(r.rules.ticksAt(at, source.thing));
		if (at === table.given.at) break;
		at = r.c.workspaces.get({ workspace: at })!.parent;
	}
	return parties;
}

/** One party as its cells read it: its key and party, and for a person or a named agent whom they count as there. */
type LineParty = {
	readonly key: string;
	readonly party: Party;
	readonly who: Who | undefined;
	readonly counted: Counted | undefined;
};

/** Party `key`'s line (`undefined`: a named party that is gone). */
function lineOf(table: Table, key: string, party: Party): Line | undefined {
	const { r, here } = table;
	const fixed = party.kind === "everyone" || party.kind === "agents";
	const label = fixed ? FIXED : labelOf(r, party, here.who);
	if (label === undefined) return undefined;
	const who =
		party.kind === "person" || party.kind === "agent" || party.kind === "agents"
			? r.rules.who(asker(party))
			: undefined;
	const counted = who === undefined ? undefined : r.rules.counted(table.here.access, who);
	const line: LineParty = { key, party, who, counted };
	const audience: TickFor = party.kind === "agents" || party.kind === "agent" ? "agents" : "people";
	const cells: Record<string, Cell> = {};
	for (const column of table.columns) {
		if (column.for !== "all" && column.for !== audience) continue;
		if (audience === "agents" && !column.agents) continue;
		cells[column.column.name] = cellOf(table, line, column);
	}
	return {
		party,
		key,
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
function asker(party: Party): Asker {
	switch (party.kind) {
		case "person":
			return { kind: "person", person: party.person };
		case "agent":
			return { kind: "agent", session: party.session };
		default:
			return { kind: "agents" };
	}
}

/** One cell (see the file's head). */
function cellOf(table: Table, line: LineParty, { column }: TableColumn): Cell {
	const tick = column.name;
	const manual = table.rows.find((row) => row.party === line.key && row.tick === tick && row.source.kind === "manual");
	const local: CellValue = manual === undefined ? "none" : manual.gives ? "given" : "withheld";
	const effective = inEffect(table, table.given, line, column);
	const without = manual === undefined ? table.given : givenWithout(table, manual);
	const others = manual === undefined ? effective : inEffect(table, without, line, column);
	const locked =
		table.own && tick === "manageTicks" && line.party.kind === "person" && isOwner(table, line.party.person);
	const look = locked
		? "locked"
		: local === "given"
			? "given"
			: local === "withheld"
				? "withheld"
				: others
					? "inherited"
					: "empty";
	const offer = offerOf(table, line, tick, local, without, locked);
	const cell = { local, effective, others };
	const canTurn = { on: offer.next.includes(toggled(cell, true)), off: offer.next.includes(toggled(cell, false)) };
	const reason = offer.reason ?? (look === "inherited" ? routeOf(table, without, line, tick) : undefined);
	return { ...cell, look, next: offer.next, canTurn, ...(reason === undefined ? {} : { reason }) };
}

/** Whether `person` has the owner flag. */
function isOwner(table: Table, person: string): boolean {
	return table.r.c.persons.get({ person })?.owner === 1;
}

/** What the thing gives there with the cell's own row `manual` left out (what the other routes give). */
function givenWithout(table: Table, manual: TickEntry): ThingHere | OwnHere {
	const rows = table.rows.filter((row) => row !== manual);
	const kinds = table.r.kinds();
	const { workspace } = table.source;
	return table.own
		? ownHereOf(workspace, rows, kinds)
		: thingHereOf(table.above, table.given.kind, workspace, rows, kinds);
}

/** Whether `column`'s tick (or Make grant) is in effect for `line`'s party where the thing gives `given`. */
function inEffect(table: Table, given: ThingHere | OwnHere, line: LineParty, column: Column): boolean {
	// Make grants are a workspace's own table's columns only: what its own thing gives is an `OwnHere`.
	if (column.kind === "make") return mayMake(table, given as OwnHere, line, column.of);
	const ticks = ticksOfLine(table, given, line);
	if (ticks.has(column.name)) return true;
	for (const tick of ticks) if (table.closure.get(tick)?.has(column.name) === true) return true;
	return false;
}

/**
 * The ticks `line`'s party has where the thing gives `given`: Everyone here's and a group's own; a person's, a named
 * agent's and the Agents' their answer (the rules' one function, the owner rule and the Agents veto included).
 */
function ticksOfLine(table: Table, given: ThingHere | OwnHere, line: LineParty): ReadonlySet<string> {
	if (line.who === undefined) return given.ticks.get(line.key) ?? NONE;
	const answer = answerOf(table, given, line);
	return answer === undefined ? NONE : new Set(answer.ticks);
}

const NONE: ReadonlySet<string> = new Set();

/** `line`'s answer where the thing gives `given` (a person, a named agent, the Agents party). */
function answerOf(table: Table, given: ThingHere | OwnHere, line: LineParty): Answer | undefined {
	const { r, source, here } = table;
	const who = line.who!;
	const counted = line.counted!;
	// A workspace's own table: what its own thing gives is an `OwnHere`.
	if (table.own) return r.rules.ownAnswer(source.workspace, { ...here.access, own: given as OwnHere }, who, counted);
	return r.rules.thingAnswer(source.thing, given, table.depths, who, counted, r.kinds());
}

/**
 * Whether `line`'s party may make what Make grant `of` names (`""`: every kind the ceiling admits for it; an
 * interface: each kind implementing it; a kind: that one) where the workspace's own thing is `own`: what its `makes`
 * there hold (a person's, a named agent's and the Agents' from their answer; Everyone here's and a group's from their
 * own Make rows).
 */
function mayMake(table: Table, own: OwnHere, line: LineParty, of: string): boolean {
	const { r, source } = table;
	const catalog = r.rules.catalog();
	const kind = r.c.workspaces.get({ workspace: source.workspace })!.kind;
	const makes =
		line.who === undefined
			? makesOf(
					own.make,
					{ parties: [line.key], named: undefined, guests: false, agent: false },
					"person",
					kind,
					catalog,
					NO_GUESTS,
				)
			: (answerOf(table, own, line)?.makes ?? NONE_MADE);
	if (of !== "" && catalog.kinds.some(({ name }) => name === of)) return makes.includes(of);
	const maker = line.party.kind === "agents" || line.party.kind === "agent" ? "agent" : "person";
	const covered = makesOf(
		ALL_ROWS,
		{ parties: [EVERYONE], named: undefined, guests: false, agent: maker === "agent" },
		maker,
		kind,
		catalog,
		NO_GUESTS,
	);
	const wanted = of === "" ? covered : covered.filter((name) => r.kinds().interfaceOf(name) === of);
	return wanted.length > 0 && wanted.every((name) => makes.includes(name));
}

const NO_GUESTS: readonly string[] = [];
const NONE_MADE: readonly string[] = [];

/** Make rows giving Everyone `@make:*`: what makes every kind the ceiling admits (a Make grant's kinds). */
const ALL_ROWS: MakeRows = { given: new Map([[EVERYONE, new Set([MAKE_ANY])]]), withheld: new Map() };

/**
 * What a click on a cell may write (`next`, the cycle's order from after `local`) and why something isn't offered:
 * nothing for a viewer without Manage ticks, an owner's Manage ticks (`locked`), a workspace's Guests group and a group
 * outside its manager's subtree; no `given` below the link, under the Agents' veto (`without`: from the other rows
 * here and above) or for a management tick on the Agents row.
 */
function offerOf(
	table: Table,
	line: LineParty,
	tick: string,
	local: CellValue,
	without: ThingHere | OwnHere,
	locked: boolean,
): { readonly next: CellValue[]; readonly reason?: MessageData } {
	if (!table.manages) return { next: [], reason: messages.message("whoMayNeedsManage") };
	if (locked) return { next: [], reason: messages.message("ownerManageTicks") };
	const placed = placementOf(table.r.c, table.source.workspace, line.party).kind;
	if (placed === "guests") return { next: [], reason: messages.message("guestsNoCells") };
	if (placed === "outside") return { next: [], reason: messages.message("groupOutsideSubtree") };
	const agents = line.party.kind === "agents" || line.party.kind === "agent";
	const noGiven = !table.linked
		? messages.message("belowLink")
		: agents && without.vetoed.has(tick)
			? messages.message("whoMayVetoed")
			: table.own && line.party.kind === "agents" && isManagementTick(tick)
				? messages.message("managementToNamed")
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
 * Which route gives `line`'s party an inherited `tick` (the cell's own row left out: `without`): a row of another
 * source for it there or where the thing is linked (its maker's, the kind's defaults, another source's), the owner
 * rule, Everyone here, one of its groups, the Agents row, or another tick that gives it.
 */
function routeOf(table: Table, without: ThingHere | OwnHere, line: LineParty, tick: string): MessageData | undefined {
	for (const row of table.linkRows) {
		if (row.party !== line.key || row.tick !== tick || !row.gives || row.source.kind === "manual") continue;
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
	const counted = line.counted;
	if (line.who?.everything === true) return messages.message("whoMayOwner");
	const via = (party: string) => without.ticks.get(party)?.has(tick) === true;
	if (counted !== undefined) {
		if (counted.parties.includes(EVERYONE) && via(EVERYONE)) return messages.message("whoMayEveryone");
		if (counted.parties.includes(AGENTS) && line.party.kind === "agent" && via(AGENTS)) {
			return messages.message("whoMayAgents");
		}
		for (const party of counted.parties) {
			if (!party.startsWith("group/") || !via(party)) continue;
			const name = table.r.c.groups.get({ group: party.slice("group/".length) })?.name ?? "";
			return messages.message("whoMayGroup", name);
		}
	}
	for (const given of ticksOfLine(table, without, line)) {
		if (table.closure.get(given)?.has(tick) === true) return messages.message("whoMayTick", given);
	}
	return undefined;
}
