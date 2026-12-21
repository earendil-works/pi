// The declaration policy of ticks (`declaration.ts`, target §3): a table of tick sets, each accepted or refused with
// its error: labels and names, and audiences over what a tick gives. Rungs over it are the rung table's
// (`rung-table.test.ts`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type MessageData, plugin, type TickInfo } from "@earendil-works/pi-roam/v1";
import type { TickFor } from "../../src/things/contract.ts";
import { checkTicks } from "../../src/things/declaration.ts";

const testNames = plugin("test");
const label = (key: string): MessageData => ({ namespace: testNames.name, key, params: [] });

/** A tick as the table writes it: its `for`, what it gives and its label (left out: one of its name). */
type Row = { readonly for?: TickFor; readonly gives?: readonly string[]; readonly label?: MessageData | undefined };

/** Runs `checkTicks` over `ticks`, as a kind's are run. */
function check(ticks: Readonly<Record<string, Row>>): void {
	const infos: TickInfo[] = Object.entries(ticks).map(([name, row]) => ({
		name,
		label: Object.hasOwn(row, "label") ? row.label : label(name),
		gives: row.gives ?? [],
	}));
	checkTicks("test.kind", infos, (tick) => (Object.hasOwn(ticks, tick) ? (ticks[tick]!.for ?? "all") : undefined));
}

const CASES: readonly {
	readonly name: string;
	readonly ticks: Readonly<Record<string, Row>>;
	readonly refused?: RegExp;
}[] = [
	{
		name: "an editing tick gives the reading one and members",
		ticks: { read: { gives: ["title"] }, write: { gives: ["read", "add"] } },
	},
	{
		name: "a people tick gives an all tick",
		ticks: { send: { for: "people", gives: ["read"] }, read: {} },
	},
	{
		name: "a people tick gives an agents-only tick: refused",
		ticks: { send: { for: "people", gives: ["bash"] }, bash: { for: "agents" } },
		refused: /test\.kind\.ticks\.send: gives "bash", which is not for people/,
	},
	{
		name: "an all tick gives a people tick: refused",
		ticks: { read: { gives: ["look"] }, look: { for: "people" } },
		refused: /test\.kind\.ticks\.read: gives "look", which is not for all/,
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
		name: "a tick named with `/`: refused",
		ticks: { "a/b": {} },
		refused: /a tick's name "a\/b" may hold no "\/"/,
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
