// The things layer's shared contract data (`contract.ts`): each value's key text, made by one function, and a party's
// key read back (`partyOf`); a caller's key as `callerKey` writes a principal's; a source's and a manager's keys alike
// for a thing, a provider and a plugin (a source's cleanup finds the groups it manages by them); a declared name's
// plugin (`pluginOfName`) and a registry row's contributor (`pluginPathOf`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import {
	callerKeyOf,
	itemKey,
	managedByKey,
	type Party,
	partyKey,
	partyOf,
	pluginOfName,
	pluginPathOf,
	type Source,
	sourceKey,
} from "../contract.ts";

describe("the shared keys", () => {
	it("give each party one key and read it back", () => {
		const parties: Party[] = [
			{ kind: "everyone" },
			{ kind: "agents" },
			{ kind: "person", person: ids.person("ann") },
			{ kind: "group", group: ids.group("kids") },
			{ kind: "agent", session: ids.session("s1") },
		];
		assert.deepEqual(parties.map(partyKey), [
			"everyone",
			"agents",
			partyKey({ kind: "person", person: ids.person("ann") }),
			partyKey({ kind: "group", group: ids.group("kids") }),
			partyKey({ kind: "agent", session: ids.session("s1") }),
		]);
		assert.deepEqual(parties.map(partyKey).map(partyOf), parties);
	});

	it("write a caller's key as `callerKey` writes its principal's", () => {
		assert.equal(
			callerKeyOf({ kind: "person", person: ids.person("ann") }),
			callerKey({ kind: "person", person: ids.person("ann"), name: "Ann" }),
		);
		assert.equal(
			callerKeyOf({ kind: "agent", session: ids.session("s1") }),
			callerKey({ kind: "worker", session: ids.session("s1") }),
		);
		assert.equal(callerKeyOf({ kind: "server" }), callerKey({ kind: "server" }));
	});

	it("key a source and a manager alike, so a source's cleanup finds the groups it manages; an item by its thing or party", () => {
		const sources: Extract<Source, { kind: "thing" | "provider" | "plugin" }>[] = [
			{ kind: "thing", thing: ids.thing("share") },
			{ kind: "provider", name: "radius" },
			{ kind: "plugin", plugin: ids.plugin("p4-ssh") },
		];
		for (const source of sources) assert.equal(managedByKey(source), sourceKey(source));
		assert.deepEqual(
			[managedByKey({ kind: "people" }), managedByKey({ kind: "workspace", workspace: ids.workspace("w") })],
			["people", "workspace/w"],
		);
		assert.deepEqual(
			[
				itemKey({ kind: "thing", thing: ids.thing("t") }),
				itemKey({ kind: "party", party: { kind: "group", group: ids.group("g") } }),
			],
			["thing/t", partyKey({ kind: "group", group: ids.group("g") })],
		);
	});
});

describe("a plugin's names", () => {
	it("reads a declared name's plugin: everything before its last dot, dots of the plugin's own name kept", () => {
		assert.equal(pluginOfName(ids.kind("p4.notes.notes")), "p4.notes", "p4.notes declares p4.notes.notes");
		assert.equal(pluginOfName(ids.kind("acme.polls.poll")), "acme.polls");
		assert.equal(pluginOfName(ids.kind("p4-test-app.board")), "p4-test-app");
	});

	it("reads a registry row's contributor as Chord names it: its folder's path in its root", () => {
		assert.equal(pluginPathOf({ plugin: "acme-suite/polls" }), "acme-suite/polls");
	});
});
