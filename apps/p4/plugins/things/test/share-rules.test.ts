// Share's pure rules (`share-order.ts`, `invite-preview.ts`, `share.ts`; target §11, §14, §18), as tables: the rows'
// order (owners first, then by role, then named parties by name, unnamed agents last; the people here first where
// known), the invite preview's words (the World's answer named per listed thing, ticks lowest rung first), and what a
// role choice writes (the plugin roles a row on its target may hold: offered there, or held by its own row there).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/p4/v1";
import {
	BACKGROUND_CONTEXT as context,
	type KindView,
	type RoleValue,
	type Rung,
	type ShareRow,
	type ThingListRow,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { previewLines } from "../invite-preview.ts";
import { write } from "../share.ts";
import { hereFirst, isHere, shareOrder } from "../share-order.ts";

const P = ids.workspace("p");

/** A share row named `name`, its other fields as given. */
function row(name: string, fields: Partial<ShareRow> = {}): ShareRow {
	return {
		partyKey: `person/${name}` as ShareRow["partyKey"],
		party: { kind: "person", person: ids.person(name) },
		name,
		unnamed: false,
		role: "editor",
		extras: [],
		from: null,
		by: { kind: "removed" },
		set: "editor",
		rowHere: true,
		opens: true,
		extrasHere: [],
		owner: false,
		...fields,
	};
}

describe("Share's order", () => {
	it("puts the owners first, then named parties by name, unnamed agents last", () => {
		const rows = [
			row("Zoe"),
			row("", { unnamed: true, partyKey: "agent/s1" as ShareRow["partyKey"] }),
			row("ann"),
			row("Owner", { owner: true }),
			row("Bob"),
		];
		assert.deepEqual(
			[...rows].sort(shareOrder).map((each) => each.name || "an agent"),
			["Owner", "ann", "Bob", "Zoe", "an agent"],
			"Share's rows in their order",
		);
	});
});

describe("Share's order by role, and with who is here", () => {
	it("puts the owners first, then Admin, Editor, Participant, Viewer, each by name", () => {
		const rows = [
			row("Vic", { role: "viewer" }),
			row("Ada", { role: "admin" }),
			row("Pat", { role: "participant" }),
			row("Owner", { owner: true, role: "editor" }),
			row("Eve", { role: "editor" }),
			row("Abe", { role: "participant" }),
		];
		assert.deepEqual(
			[...rows].sort(shareOrder).map((each) => each.name),
			["Owner", "Ada", "Eve", "Abe", "Pat", "Vic"],
		);
	});

	it("puts the people here first, each part in Share's order", () => {
		const rows = [row("Ada", { role: "admin" }), row("Vic", { role: "viewer" }), row("Pat", { role: "participant" })];
		const here = new Set([ids.person("Vic"), ids.person("Pat")]);
		assert.deepEqual(
			[...rows].sort(hereFirst(here)).map((each) => [each.name, isHere(each, here)]),
			[
				["Pat", true],
				["Vic", true],
				["Ada", false],
			],
		);
	});
});

/** A kind of `ticks` (name, lowest rung for people), each for people. */
function kind(name: string, ticks: Readonly<Record<string, Rung>>): KindView {
	return {
		name: ids.kind(name),
		plugin: ids.plugin("test.kinds"),
		version: 1,
		ticks: Object.entries(ticks).map(([tick, rung]) => ({
			name: tick,
			label: { namespace: "test", key: tick, params: [] },
			for: "people",
			atLeast: { people: { rung, roles: [] }, agents: { rung, roles: [] } },
			gives: [],
		})),
		make: null,
		roles: [],
		override: false,
		appliesOnlyBelow: false,
		implements: ids.kind(""),
		served: [],
	};
}

/** A things-list row of `kind`, from `from` (`null`: here). */
function thing(name: string, kindName: string, from: typeof P | null, hidden = false): ThingListRow {
	return {
		thing: ids.thing(name),
		kind: ids.kind(kindName),
		implements: ids.kind(""),
		name,
		view: null,
		from,
		level: from === null ? 1 : 0,
		hidden,
		available: true,
		letIn: true,
		fixed: false,
		kept: null,
		blocked: null,
		shares: false,
		ticks: [],
	};
}

describe("the invite preview's words", () => {
	const KINDS = {
		"t.document": kind("t.document", { read: "viewer", write: "participant" }),
		"t.defaults": kind("t.defaults", { edit: "editor", read: "viewer" }),
	};
	const ROWS = [
		thing("Plan", "t.document", null),
		thing("Rules", "t.defaults", null),
		thing("Unknown", "t.gone", null),
	];
	it("names each thing the World's answer gives ticks on, lowest rung first; a thing not listed or of no known kind left out", () => {
		const lines = previewLines(ROWS, KINDS, [
			{ thing: ids.thing("Rules"), ticks: ["read", "edit"] },
			{ thing: ids.thing("Plan"), ticks: ["read"] },
			{ thing: ids.thing("Unknown"), ticks: ["read"] },
			{ thing: ids.thing("Not listed"), ticks: ["read"] },
		]).map(({ row: each, ticks }) => `${each.name}: ${ticks.map((tick) => tick.name).join(", ")}`);
		assert.deepEqual(lines, ["Plan: read", "Rules: read, edit"], "the preview's lines");
	});
});

// M2b review (Astra must 3): Share copied every plugin role a row has, from wherever, to the row it writes; `setRole`
// refuses one not offered there that the party's own row there doesn't hold, so Editor on a board was refused.
describe("what a role choice writes", () => {
	const MODERATOR: RoleValue = { name: "test.moderator", label: { namespace: "test", key: "moderator", params: [] } };
	const HELPER: RoleValue = { name: "test.helper", label: { namespace: "test", key: "helper", params: [] } };
	/** The `setRole` calls `choose` makes for `shown`, with `offered` offered on its target. */
	async function written(shown: ShareRow, choice: Parameters<typeof write>[2], offered: readonly RoleValue[]) {
		const calls: unknown[] = [];
		const share = {
			setRole: async (args: unknown) => {
				calls.push(args);
				return null;
			},
			unsetRole: async () => null,
		} as unknown as Parameters<typeof write>[0];
		await write(share, shown, choice, offered, undefined, context);
		return calls.map((call) => (call as { readonly extras?: readonly string[] }).extras);
	}

	it("keeps the roles offered there and those its own row there holds, never one set elsewhere not offered there", async () => {
		const editor = { kind: "rung", role: "editor" } as const;
		// Moderator comes down from the place; the board offers none, and Kim has no row on it.
		const fromAbove = row("kim", { rowHere: false, extras: [MODERATOR.name], extrasHere: [] });
		assert.deepEqual(await written(fromAbove, editor, []), [[]], "a role set elsewhere, not offered on the board");
		assert.deepEqual(await written(fromAbove, editor, [MODERATOR]), [[MODERATOR.name]], "offered there: kept");
		// Kim's own row holds Moderator, whose kind went: a rung change keeps it.
		const held = row("kim", { extras: [MODERATOR.name], extrasHere: [MODERATOR.name] });
		assert.deepEqual(await written(held, editor, []), [[MODERATOR.name]], "the role Kim's own row holds");
		// M2b recheck (Astra must 1): Admin wins outright (no plugin role shown), yet Kim's own row still holds
		// Moderator.
		const admin = row("kim", { role: "admin", extras: [], extrasHere: [MODERATOR.name] });
		assert.deepEqual(await written(admin, editor, []), [[MODERATOR.name]], "Admin to Editor keeps Kim's own role");
		// M2b recheck 2 (Astra should): a row an earlier store kept may name a role twice; `setRole` refuses that.
		const twice = row("kim", { extras: [MODERATOR.name], extrasHere: [MODERATOR.name, MODERATOR.name] });
		assert.deepEqual(await written(twice, editor, [MODERATOR]), [[MODERATOR.name]], "each role once");
		// A plugin role toggled: added beside what is kept, or taken off.
		const toggle = { kind: "extra", role: HELPER.name } as const;
		assert.deepEqual(await written(fromAbove, toggle, [HELPER]), [[HELPER.name]], "Helper added, Moderator not kept");
		const both = row("kim", { extras: [MODERATOR.name, HELPER.name], extrasHere: [MODERATOR.name, HELPER.name] });
		assert.deepEqual(await written(both, toggle, [HELPER]), [[MODERATOR.name]], "Helper taken off");
	});
});
