// The declaration policy of ticks (`declaration.ts`, target §3): a table of tick sets, each accepted or refused with
// its error. Labels and names, audiences over what a tick gives, and rungs over it: a tick's lowest rung is never below
// that of a tick it gives (a rung's ticks are closed), compared by rung entries only (a plugin role only adds).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { admin, editor, type MessageData, participant, type TickInfo, viewer } from "@earendil-works/p4/v1";
import type { TickFor } from "../contract.ts";
import { checkTicks } from "../declaration.ts";
import { ADMIN_REACH, type Reach, type Rung } from "../rungs.ts";

const label = (key: string): MessageData => ({ namespace: "test", key, params: [] });

/** A tick as the table writes it: its `for`, lowest rung, plugin roles and what it gives. */
type Row = {
	readonly for?: TickFor;
	readonly rung?: Rung;
	readonly roles?: readonly string[];
	readonly gives?: readonly string[];
	readonly label?: MessageData | undefined;
};

/** Runs `checkTicks` over `ticks`, as a kind's are run. */
function check(ticks: Readonly<Record<string, Row>>): void {
	const infos: TickInfo[] = Object.entries(ticks).map(([name, row]) => ({
		name,
		label: Object.hasOwn(row, "label") ? row.label : label(name),
		gives: row.gives ?? [],
	}));
	const forOf = (tick: string) => (Object.hasOwn(ticks, tick) ? (ticks[tick]!.for ?? "all") : undefined);
	const reachOf = (tick: string): Reach =>
		ticks[tick]?.rung === undefined && ticks[tick]?.roles === undefined
			? ADMIN_REACH
			: { rung: ticks[tick]!.rung ?? admin, roles: [...(ticks[tick]!.roles ?? [])] };
	checkTicks("test.kind", infos, forOf, reachOf);
}

const CASES: readonly {
	readonly name: string;
	readonly ticks: Readonly<Record<string, Row>>;
	readonly refused?: RegExp;
}[] = [
	{
		name: "an editing tick at Participant gives reading at Viewer",
		ticks: { read: { rung: viewer, gives: ["title"] }, write: { rung: participant, gives: ["read", "add"] } },
	},
	{
		name: "a tick given by one at the same rung",
		ticks: { configure: { rung: editor, gives: ["edit"] }, edit: { rung: editor } },
	},
	{
		name: "ticks without `atLeast` are Admin's: an Admin tick gives another",
		ticks: { manage: { gives: ["export"] }, export: {} },
	},
	{
		name: "Admin's tick gives a lower one",
		ticks: { manage: { gives: ["read"] }, read: { rung: viewer } },
	},
	{
		name: "a lower tick gives a higher one: refused, a rung's ticks are closed",
		ticks: { moderate: { rung: participant, gives: ["export"] }, export: { rung: admin } },
		refused:
			/test\.kind\.ticks\.moderate: at participant, gives "export", which is at admin: a rung's ticks are closed/,
	},
	{
		name: "a Viewer tick gives an Editor one: refused",
		ticks: { read: { rung: viewer, gives: ["configure"] }, configure: { rung: editor } },
		refused: /at viewer, gives "configure", which is at editor/,
	},
	{
		name: "a plugin role only adds: Admin or Moderator locks, which gives Participant's post",
		ticks: { post: { rung: participant }, lock: { rung: admin, roles: ["acme.forums.moderator"], gives: ["post"] } },
	},
	{
		name: "only a plugin role named: Admin's rung, which gives anything",
		ticks: { post: { rung: participant }, pin: { roles: ["acme.forums.moderator"], gives: ["post"] } },
	},
	{
		name: "rung entries are compared: Participant or Moderator gives an Editor tick, refused",
		ticks: {
			edit: { rung: editor },
			lock: { rung: participant, roles: ["acme.forums.moderator"], gives: ["edit"] },
		},
		refused: /at participant, gives "edit", which is at editor/,
	},
	{
		name: "the given tick's plugin roles don't count: a Viewer tick giving a Moderator-or-Participant one, refused",
		ticks: {
			post: { rung: participant, roles: ["acme.forums.moderator"] },
			read: { rung: viewer, gives: ["post"] },
		},
		refused: /at viewer, gives "post", which is at participant/,
	},
	{
		name: "a people tick gives an agents-only tick: refused",
		ticks: { send: { for: "people", rung: participant, gives: ["bash"] }, bash: { for: "agents", rung: viewer } },
		refused: /test\.kind\.ticks\.send: gives "bash", which is not for people/,
	},
	{
		name: "a tick without a label: refused",
		ticks: { read: { label: undefined } },
		refused: /test\.kind\.ticks\.read: a tick needs a label/,
	},
	{
		name: "a tick giving `name`: refused",
		ticks: { read: { gives: ["name"] } },
		refused: /"name" is on every reference, no tick gives it/,
	},
	{
		name: "a tick named with `@`: refused",
		ticks: { "@make": {} },
		refused: /a tick's name "@make" may hold no "\/" or "@"/,
	},
];

describe("checkTicks", () => {
	for (const { name, ticks, refused } of CASES) {
		it(name, () => {
			if (refused === undefined) check(ticks);
			else assert.throws(() => check(ticks), refused);
		});
	}
});
