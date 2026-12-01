// Who may on the page (target §11, the headless layer): `useWhoMay(workspace, thing, { ticks?, parties? })`, the
// `WhoMay` object of the thing (the workspace's own when `thing` is it) for this screen, held through `useHeld`: its
// columns (only `ticks` when given), its lines (only the party kinds `parties` names), paged; and its writes, both
// `Workspace.setTick` (Manage ticks): `set` writes one value, `toggle` the value that makes the tick's effect `on`
// (off withholds while another route gives it, else clears; on gives, or clears a local ✕ another route covers). The
// components (`ShareAndTicks`) and any plugin's own form build on it. Hooks only: the base bundle carries this file.

import {
	type CellValue,
	type Column,
	type Context,
	type Line,
	type Party,
	partyKey,
	WhoMay,
	withTicks,
} from "@earendil-works/p4/v1";
import { useWatch } from "@earendil-works/p4/v1/web";
import { type ListScreen, useView } from "./lists-page.ts";
import { thingHoldOf, useThingHold, useWorkspace } from "./thing-page.ts";

/** What `useWhoMay` answers: loading, denied, or the table with its writes. */
export type WhoMayHold =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| {
			readonly kind: "ready";
			readonly ticks: readonly Column[];
			readonly lines: readonly Line[];
			readonly moreAfter: boolean;
			readonly more: (context: Context) => Promise<null>;
			/** Writes `value` into `party`'s `tick` cell here (its manual row). */
			readonly set: (party: Party, tick: string, value: CellValue, context: Context) => Promise<null>;
			/** Writes what makes `party`'s `tick` in effect (`on`) or not, where its cell's `canTurn` allows. */
			readonly toggle: (party: Party, tick: string, on: boolean, context: Context) => Promise<null>;
	  };

/** The party kinds a Who may form shows lines of. */
export type WhoMayParties = readonly Party["kind"][];

/** The Who may table of `thing` in `workspace`, its columns narrowed to `ticks`, its lines to `parties`. */
export function useWhoMay(
	workspace: string,
	thing: string,
	options: { readonly ticks?: readonly string[]; readonly parties?: WhoMayParties } & ListScreen = {},
): WhoMayHold {
	const view = useView(options);
	const { parties, ticks } = options;
	const shows = (kind: Party["kind"]) => parties === undefined || parties.includes(kind);
	const hold = thingHoldOf(
		useThingHold(WhoMay, {
			workspace,
			thing,
			view,
			persons: shows("person"),
			groups: shows("group"),
			agents: shows("agent"),
		}),
	);
	const ref = hold.kind === "ready" ? hold.ref : undefined;
	const columns = useWatch(ref?.ticks);
	const list = useWatch(ref?.lines);
	const held = useWorkspace(workspace);
	const manage = held.kind === "ready" ? withTicks(held.ref, "manageTicks") : undefined;
	if (hold.kind === "denied") return DENIED;
	if (ref === undefined || columns === undefined || list === undefined) return LOADING;
	// The params already narrow persons, groups and named agents on the server; Everyone here and Agents, which come
	// always, are narrowed here (two lines at most: they come first).
	const lines = parties === undefined ? list.rows : list.rows.filter((line) => shows(line.party.kind));
	const set = async (party: Party, tick: string, value: CellValue, ctx: Context): Promise<null> => {
		// Only a Manage ticks holder is offered a change (`next` is empty for anyone else).
		if (manage === undefined) throw new Error("Who may: changing a cell needs Manage ticks here");
		await manage.setTick({ thing, party, tick, value }, ctx);
		return null;
	};
	return {
		kind: "ready",
		ticks: ticks === undefined ? columns : columns.filter((column) => ticks.includes(column.name)),
		lines,
		moreAfter: list.moreAfter,
		more: (ctx) => ref.more(ctx),
		set,
		toggle: (party, tick, on, ctx) => {
			const key = partyKey(party);
			const cell = lines.find((line) => line.key === key)?.cells[tick];
			if (cell === undefined) throw new Error(`Who may: no cell ${tick} for ${key}`);
			return set(party, tick, toggled(cell, on), ctx);
		},
	};
}

/** What a switch writes to turn a cell's effect `on` or off (target §11, `toggle`). */
export function toggled(cell: { readonly local: CellValue; readonly others: boolean }, on: boolean): CellValue {
	if (!on) return cell.others ? "withheld" : "none";
	return cell.local === "withheld" && cell.others ? "none" : "given";
}

const LOADING = { kind: "loading" } as const;

const DENIED = { kind: "denied" } as const;
