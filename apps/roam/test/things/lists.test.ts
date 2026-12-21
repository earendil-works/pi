// The lists' rows and orders (`lists.ts`): the things lists order nearest last (by `level`, then the key), every other
// whole list by its key alone (`id`: the page sorts by name); the archive list newest archived first, the id breaking
// ties (both descending); the management row is a thing row with `onlyHere`, and a thing row refuses it (rows are closed objects); a
// child row's presence is tagged, an inert one with no facts; the people rows' contracts change their declaration only
// with their version.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	ChildRow,
	checkValue,
	epochOf,
	Locate,
	ManagedRow,
	ManagedThingsList,
	Request,
	RequestInbox,
	SessionRequests,
	SessionRequestWrites,
	type ThingListRow,
	ThingListRow as ThingListRowSchema,
	ThingsList,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { serveLists } from "../../src/things/list-objects.ts";
import {
	AgentsPicker,
	ArchivedList,
	ArchivedRowOrder,
	ChildRowOrder,
	PickerList,
	PickerRowOrder,
	ShareList,
	ShareRowOrder,
	ThingRowOrder,
} from "../../src/things/lists.ts";
import { serveWorkspace } from "../../src/things/workspace-object.ts";
import { TestArea } from "./kinds.ts";

/** A person's party key, from their id's text. */
const personKey = (id: string) => partyKey({ kind: "person", person: ids.person(id) });

const row = (id: string, name: string, hidden = false, level = 0): ThingListRow => ({
	thing: ids.thing(id),
	kind: ids.kind("pi.markdown-documents.document"),
	implements: ids.kind(""),
	name,
	view: null,
	from: null,
	level,
	hidden,
	available: true,
	letIn: true,
	fixed: false,
	kept: null,
	blocked: null,
	shares: false,
	ticks: ["read"],
	places: true,
});

describe("the lists' orders", () => {
	it("thing rows order nearest last (by level, then key); party, picker and child rows by their key alone", () => {
		const things = [
			row("c", "a", true, 2),
			row("b", "zebra"),
			row("a2", "apple", false, 2),
			row("a1", "apple", false, 1),
		];
		assert.deepEqual(
			things.sort((a, b) => ThingRowOrder.compare(a, b)).map(({ thing }) => thing),
			["b", "a1", "a2", "c"],
		);
		const share = (id: string, name: string) => ({
			partyKey: personKey(id),
			party: { kind: "person", person: ids.person(id) } as const,
			name,
			unnamed: false,
			role: "viewer" as const,
			extras: [],
			from: null,
			by: { kind: "removed" } as const,
			set: "viewer" as const,
			rowHere: true,
			opens: true,
			extrasHere: [],
			owner: false,
			elevation: null,
		});
		assert.deepEqual(
			[share("p2", "a"), share("p1", "b")]
				.sort((a, b) => ShareRowOrder.compare(a, b))
				.map(({ partyKey }) => partyKey),
			[personKey("p1"), personKey("p2")],
		);
		const pick = (id: string, name: string) => ({
			partyKey: personKey(id),
			party: { kind: "person", person: ids.person(id) } as const,
			name,
			unnamed: false,
		});
		assert.deepEqual(
			[pick("z", "a"), pick("a", "z")].sort((a, b) => PickerRowOrder.compare(a, b)).map(({ partyKey }) => partyKey),
			[personKey("a"), personKey("z")],
		);
		const child = (id: string, name: string): ChildRow => ({
			workspace: ids.workspace(id),
			kind: TestArea.name,
			name,
			leaf: false,
			presence: { kind: "inert" },
		});
		assert.deepEqual(
			[child("w2", "a"), child("w0", "b")]
				.sort((a, b) => ChildRowOrder.compare(a, b))
				.map(({ workspace }) => workspace),
			["w0", "w2"],
		);
	});

	it("the archive list pages the newest archived first, the id breaking ties", () => {
		const archived = (id: string, at: number) => ({
			workspace: ids.workspace(id),
			kind: TestArea.name,
			name: id,
			parent: ids.workspace("p"),
			archivedAt: epochOf(at),
		});
		const rows = [archived("w2", 1), archived("w1", 1), archived("w0", 2)];
		assert.deepEqual(
			rows.sort((a, b) => ArchivedRowOrder.compare(a, b)).map(({ workspace }) => workspace),
			["w0", "w2", "w1"],
		);
	});
});

describe("the rows", () => {
	it("a management row is a thing row (one the reader isn't let in on: `letIn` false); neither has `onlyHere`", () => {
		const managed = { ...row("a", "a"), letIn: false };
		assert.equal(checkValue(ManagedRow, managed), undefined);
		assert.equal(checkValue(ThingListRowSchema, managed), undefined);
		assert.notEqual(checkValue(ManagedRow, { ...managed, onlyHere: true }), undefined);
	});

	it("a child row is present with its facts, its own access, the kinds living there and marks, or inert with none", () => {
		const present = {
			workspace: ids.workspace("w"),
			kind: TestArea.name,
			name: "W",
			leaf: false,
			presence: {
				kind: "present",
				touchedAt: ids.epochMs(1),
				attention: "none",
				summary: null,
				access: { private: false, count: 0, elevated: 0 },
				kinds: [TestArea.name],
				marks: {},
			},
		};
		assert.equal(checkValue(ChildRow, present), undefined);
		assert.equal(
			checkValue(ChildRow, {
				workspace: ids.workspace("w"),
				kind: TestArea.name,
				name: "W",
				leaf: false,
				presence: { kind: "inert" },
			}),
			undefined,
		);
		const leaked = {
			workspace: ids.workspace("w"),
			kind: TestArea.name,
			name: "W",
			leaf: false,
			presence: { kind: "inert", touchedAt: ids.epochMs(1) },
		};
		assert.notEqual(checkValue(ChildRow, leaked), undefined);
	});
});

// The lists' and the store's contracts change their declaration only with their version: each is pinned here by its
// version and fingerprint, so a changed member without a new version fails (versions start at 1 at the first release).
describe("the lists' contracts", () => {
	it("change their declaration only with their version", () => {
		const pinned = [
			ThingsList,
			ManagedThingsList,
			ShareList,
			Locate,
			Workspace,
			ThingsStore,
			Things,
			Request,
			RequestInbox,
			SessionRequests,
			SessionRequestWrites,
			ArchivedList,
			PickerList,
			AgentsPicker,
		].map(({ name, version, fingerprint }) => [name, version, fingerprint]);
		assert.deepEqual(pinned, [
			["pi.things.things-list", 1, "8259ed8b1441fe36"],
			["pi.things.managed-things-list", 1, "8259ed8b1441fe36"],
			["pi.things.share-list", 1, "475b7b8e63a5e517"],
			["pi.things.locate", 1, "d0828a64fe3f96ab"],
			["pi.things.workspace", 1, "987d853cebee4a51"],
			["pi.things.store", 1, "dd1bffee04fa4b23"],
			["pi.things.things", 1, "c87ec44d0ce5003c"],
			["pi.things.request", 1, "7c10f7bf9f6544d0"],
			["pi.things.request-inbox", 1, "ec017cdc9bfeffa5"],
			["pi.things.session-requests", 1, "02d47fc312e49534"],
			["pi.things.session-request-writes", 1, "7238513afb0fa3a9"],
			["pi.things.archived-list", 1, "24f9a72bd0638b38"],
			["pi.things.picker-list", 1, "66f1f23e33d2bdeb"],
			["pi.things.agents-picker", 1, "74e22928398e7f57"],
		]);
	});
});

// The lists' own sources (local contracts, `list-objects.ts`) change their declaration only with their version too.
describe("the lists' sources' contracts", () => {
	it("change their declaration only with their version", () => {
		const served: [string, number, string][] = [];
		const host = {
			serve: ({ name, version, fingerprint }: { name: string; version: number; fingerprint: string }) =>
				void served.push([name, version, fingerprint]),
		};
		// The served contracts are all `serveLists` hands its host.
		serveLists(host as unknown as Parameters<typeof serveLists>[0]);
		const sources = [
			"pi.things.thing-rows",
			"pi.things.managed-rows",
			"pi.things.located",
			"pi.things.archived-rows",
			"pi.things.picker-rows",
			"pi.things.agent-rows",
			"pi.things.share-rows",
		];
		assert.deepEqual(
			served.filter(([name]) => sources.includes(name)),
			[
				["pi.things.located", 1, "36e1b82efd81eeed"],
				["pi.things.archived-rows", 1, "fdd1d5ae600e649d"],
				["pi.things.thing-rows", 1, "42cca4bb1f3ad22e"],
				["pi.things.managed-rows", 1, "42cca4bb1f3ad22e"],
				["pi.things.share-rows", 1, "57528afa75aaa383"],
				["pi.things.picker-rows", 1, "db3a56c805cc0199"],
				["pi.things.agent-rows", 1, "bf9ecb1fb9700d52"],
			],
		);
	});
});

// The `Workspace` object's own sources (local contracts, `workspace-object.ts`) likewise.
describe("the workspace object's sources' contracts", () => {
	it("change their declaration only with their version", () => {
		const served: [string, number, string][] = [];
		const host = {
			serve: ({ name, version, fingerprint }: { name: string; version: number; fingerprint: string }) =>
				void served.push([name, version, fingerprint]),
		};
		serveWorkspace(host as unknown as Parameters<typeof serveWorkspace>[0]);
		assert.deepEqual(
			served.filter(([name]) => name !== Workspace.name),
			[
				["pi.things.pi-workspace", 1, "23324de51924863e"],
				["pi.things.workspace-line", 1, "266f6634b6cc90df"],
				["pi.things.place-roles", 1, "0a3085388c19a3a1"],
				["pi.things.child-rows", 1, "bc0b621f05ed61ac"],
			],
		);
	});
});
