// Share's pure rules (`share-order.ts`, `share.ts`; target §11, §14, §18), as tables: the rows'
// order (owners first, then by role, then named parties by name, unnamed agents last; the people here first where
// known), and what a role choice writes (each only what it names: the server keeps the rest of the row).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { BACKGROUND_CONTEXT as context, type ShareRow } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { write } from "../share.ts";
import { hereFirst, isHere, shareOrder } from "../share-order.ts";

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
		elevation: null,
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

describe("what a role choice writes", () => {
	const MODERATOR = "test.moderator";
	/** The calls `write` makes for `shown`'s choice `choice` on thing `thing`, each as its method and arguments. */
	async function written(shown: ShareRow, choice: Parameters<typeof write>[2], thing = ids.thing("board")) {
		const calls: [string, unknown][] = [];
		const record = (method: string) => async (args: unknown) => {
			calls.push([method, args]);
			return null;
		};
		const share = {
			setRole: record("setRole"),
			setRoleExtra: record("setRoleExtra"),
			unsetRole: record("unsetRole"),
		} as unknown as Parameters<typeof write>[0];
		await write(share, shown, choice, thing, context);
		return calls;
	}

	it("sends a rung alone, one plugin role toggled as shown, Use inherited and None, each on the thing", async () => {
		const kim = row("kim", { extras: [MODERATOR], extrasHere: [MODERATOR] });
		const board = ids.thing("board");
		assert.deepEqual(await written(kim, { kind: "rung", role: "viewer" }), [
			["setRole", { party: kim.party, role: "viewer", thing: board }],
		]);
		assert.deepEqual(await written(kim, { kind: "extra", role: MODERATOR }), [
			["setRoleExtra", { party: kim.party, extra: MODERATOR, on: false, thing: board }],
		]);
		assert.deepEqual(await written(row("leo"), { kind: "extra", role: MODERATOR }), [
			["setRoleExtra", { party: row("leo").party, extra: MODERATOR, on: true, thing: board }],
		]);
		assert.deepEqual(await written(kim, { kind: "inherit" }), [["unsetRole", { party: kim.party, thing: board }]]);
		assert.deepEqual(await written(kim, { kind: "remove" }), [
			["setRole", { party: kim.party, role: "none", thing: board }],
		]);
	});
});
