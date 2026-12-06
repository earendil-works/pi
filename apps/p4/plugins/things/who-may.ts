// Who may (target §11, "The forms, three layers"), shared through `/v1`: `WhoMay`, the data layer of a thing's (or a
// workspace's own) Who may table, one per workspace, thing and screen: its columns (the kind's ticks; on a workspace
// also its Make columns, `@make:*`, each interface's and each kind's) and its lines, one per party, paged, each with a
// cell per column whose audience covers the party. Admitted for whoever is let in on the thing (on the workspace
// itself, anyone present), and for a Manage ticks holder there on a thing available there (the management listing's
// rule). The one write is `Workspace.setTick`. Served by the things layer's World (ERNDL-1379); the page's hook is
// `useWhoMay` (`who-may-page.ts`).
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	int,
	KindName,
	listOf,
	lit,
	map,
	method,
	obj,
	oneOf,
	opt,
	ordered,
	PartyKey,
	Server,
	type Static,
	str,
	ThingOrWorkspaceId,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { Party, TickFor } from "./contract.ts";
import { MessageValue } from "./kinds-view.ts";
import { thingsPlugin } from "./plugin.ts";

/** A cell's own value here: none, given, withheld (its manual row). */
export const CellValue = oneOf("none", "given", "withheld");

/** A cell's own value (see `CellValue`). */
export type CellValue = Static<typeof CellValue>;

/**
 * A column: one of the kind's ticks (its name, label and audience), or on a workspace one Make grant (`@make:*`,
 * `@make:<interface>`, `@make:<kind>`; `makes` the interface's or kind's name, `NO_KIND` for `@make:*`), which the page folds
 * into one Make column.
 */
export const Column = union([
	obj({ kind: lit("tick"), name: str(), label: MessageValue, for: TickFor }),
	obj({ kind: lit("make"), name: str(), makes: KindName }),
]);

/** A column (see `Column`). */
export type Column = Static<typeof Column>;

/**
 * One cell, as the server computes it: `local`, its own value here; `effective`, whether the party has the tick after
 * every route; `others`, whether another route gives it (the local row aside); `look`, how it shows (✓, ✕, greyed ✓,
 * empty, locked: an owner's Manage ticks); `next`, the values a click may write, in the cycle's order (empty: nothing
 * offered); `canTurn`, whether a switch may turn it on or off; `reason`, why a change isn't offered.
 */
export const Cell = obj({
	local: CellValue,
	effective: bool(),
	others: bool(),
	look: oneOf("given", "withheld", "inherited", "empty", "locked"),
	next: arr(CellValue),
	canTurn: obj({ on: bool(), off: bool() }),
	reason: opt(MessageValue),
});

/** One cell (see `Cell`). */
export type Cell = Static<typeof Cell>;

/**
 * One party's line: the party, its key (`partyKey`), `rank` (0 for Everyone here, 1 for Agents, 2 for every other
 * party), its label under the hidden-names rule (`""` for the fixed lines and for an agent the caller may not name,
 * `unnamed`: the page words them), `sort` (the label folded) and a cell per column whose audience covers the party, by
 * column name. Lines are ordered by `rank`, `unnamed`, `sort`, then `key`: the fixed lines first, unnamed agents after
 * the named parties.
 */
export const Line = obj({
	party: Party,
	partyKey: PartyKey,
	rank: int(),
	label: str(),
	unnamed: bool(),
	sort: str(),
	cells: map(Cell),
});

/** One party's line (see `Line`). */
export type Line = Static<typeof Line>;

/**
 * What a switch writes to turn a cell's effect `on` or off (target §11, `toggle`): off withholds while another route
 * gives the tick, else clears; on gives, or clears a local ✕ another route covers. The server's `canTurn` and the
 * page's `toggle` both say it with this.
 */
export function toggled(cell: { readonly local: CellValue; readonly others: boolean }, on: boolean): CellValue {
	if (!on) return cell.others ? "withheld" : "none";
	return cell.local === "withheld" && cell.others ? "none" : "given";
}

/**
 * The lines' order, as their source keeps them: the fixed lines first, unnamed agents after the named parties, then by
 * the folded label, the key last.
 */
export const LineOrder = ordered(Line, { key: ["partyKey"], order: ["rank", "unnamed", "sort", "partyKey"] });

/**
 * The Who may table of `thing` (the workspace itself when it is `workspace`) in `workspace`, for one screen (`screen`),
 * with the lines of persons, groups and named agents as asked (Everyone here and Agents always).
 */
export const WhoMay = thingsPlugin.remote("who-may", {
	version: 1,
	params: {
		workspace: WorkspaceId,
		thing: ThingOrWorkspaceId,
		screen: str(),
		persons: bool(),
		groups: bool(),
		agents: bool(),
	},
	hostAddress: () => Server(),
	admission: obj({}),
	state: { ticks: arr(Column), lines: listOf(Line) },
	methods: { more: method() },
});
