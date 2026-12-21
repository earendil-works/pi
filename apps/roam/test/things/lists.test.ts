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
import { RequestInboxV1, RequestV1, SessionRequestsV1 } from "../../src/things/request-contract.ts";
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

	it("a child row is present with its facts, its own access and marks, or inert with none", () => {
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

// The lists' and the store's contracts change their declaration only with their version (ERNDL-1524, 1502, 1537):
// ERNDL-1503 replaced the people list by `ShareList` and changed `Locate`, `Workspace` and the store in place at their
// versions (fresh data at its landing, no compatibility kept before the release: every built-in restarts with them);
// step 3 added the invite link case of `ShareBy`, `ShareRow`'s `set`, `rowHere` and `whenPrivate`, rows' `shares` and
// `Workspace.invitePreview`; round 2 rows' `opens`; round 3 `whenPrivate`'s `null` on a thing's list and the preview's
// `agents` as the things alone; ERNDL-1547's `ticks` on thing rows moved the things lists and `Locate` to their next
// versions. ERNDL-1607 added the store's `removePerson` and `endSignIns` at version 5: methods of the things plugin's own
// server object, which only its own facets call and which restart with it; no stored member changed. The archive list
// across the subtree changed `ArchivedRow` (`parent`, `archivedAt`; no `sort`) and its order: `ArchivedList` version 2.
// A workspace's make took starter things until a make request stopped naming any: `Workspace` version 2, the store's
// version 6. The store's version 7 says on a group member row whether `removeMember` takes it; version 8 binds records
// of any plugin to things (the secrets plugin's before) and ends no sign-ins (the sign-in plugin's); version 9 names
// `checkRecordThing` for what it checks. A group's manager removes it through `Workspace` (version 3) and renames it
// through `Group`: the store's `removeGroup` and `renameGroup` at version 10; no stored member changed. Version 11:
// `removeMember` takes the caller, its manager checked at the write's turn. `Locate` 3 answers a group at its home as
// itself (`group`). The store's version 12: a person's group row's `home` (`Person` 2); no stored member changed.
// Version 14: `setOwner`, an owner giving or taking the owner flag (`AllPeople` 3); no stored member changed. Version
// 15 adds `fixed` to `make`, writing the existing column from the first commit. Version 16: `beginRestore`,
// `endRestore`, `markRestoreStuck` and `stuckRestore`, a restore holding the things layer still; no stored member
// changed. `Workspace` 4: a row's facts leave `info` for `activity`, given by `present`; no stored member changed.
// `ShareList` 2 and `Locate` 4: a share row without `inherited` and `whenPrivate` (`PartyInherited`, `PrivatePreview`),
// with `extrasHere` (what Share's write keeps). `Workspace` 5: the plugin roles offered (`roles`, given by `share`),
// which `setRole` checks; `moveReport` and `invitePreview` leave for `MovePreview`, `InvitePreview` and `InviteAgents`
// (the store's `invitePreview` with them, and its share rows' `extrasHere`: version 17); a child row's `leaf`; no
// stored member changed. `AgentsPicker` 2: a paged list over the World's view, searched as its input. `PickerList` 2: a
// row without `rank`. The store's version 18: `syncPluginPeople` and `syncPluginGroups`. Kept things (target §4, "Kept
// things"): a row's `kept` (`ThingsList` and `ManagedThingsList` 3, `Locate` 5, their sources 3 and 5), the store's
// version 19 (`make`'s and `remove`'s `kept`, `kept`, `keptOf`, `restoring`; the things table's version 2 stores the
// columns). Version 20 adds the runs and policy methods. Version 21 adds `revokeDirectAccess` for synced people:
// it removes grants from the existing roles table; no stored definition changed. Version 22 adds the Inbox's reads
// and change signals without changing the existing Things tables. Version 23: the seeded
// kinds' pushers' members (lock requests, seeds, records, bind and settle). Version 24: `reportPush` and
// `policyValues`. Version 25 adds request mutations and admission reads. `Workspace` 6 adds the people-only Request tick.
// `Workspace` 7: a present child row's own access (`RowAccess`); no stored member changed.
// Store version 26 and `RequestInbox` 2 add the actionable page. `RequestInbox` 1 keeps its original contract.
// Store version 27 backs the worker's request history and writes. Version 28 adds `raiseRoleRequest`. Version 29
// adds `raiseThingRequest` and the Make target in `requestHeads`, read from the existing request input. Store
// version 30 adds the push step and lock members. Store version 31 and SessionRequestWrites version 2 share one
// typed worker raise without changing a stored definition. `Request` 2 and the store's 33 can read at an exact
// committed conversation entry; `Request` 1 keeps the original read. SessionRequests 2 adds Make schema discovery. A
// row's `places` (whether the caller reaches its kind's `placeAtLeast` at the list's workspace): `ThingsList` and
// `ManagedThingsList` 5, `Locate` 7. Store version 39 adds `requestOutcomes`, a request's outcome by id
// (`RequestOutcomeOf`); no stored definition changed. Version 40: `requestDeletions` (the Inbox's revision moved by a
// removal's deleted requests).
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
			RequestV1,
			Request,
			RequestInboxV1,
			RequestInbox,
			SessionRequestsV1,
			SessionRequests,
			SessionRequestWrites,
			ArchivedList,
			PickerList,
			AgentsPicker,
		].map(({ name, version, fingerprint }) => [name, version, fingerprint]);
		assert.deepEqual(pinned, [
			["pi.things.things-list", 5, "8259ed8b1441fe36"],
			["pi.things.managed-things-list", 5, "8259ed8b1441fe36"],
			["pi.things.share-list", 3, "475b7b8e63a5e517"],
			["pi.things.locate", 8, "9db3e7862c756037"],
			["pi.things.workspace", 10, "b5e0f084cdba4c33"],
			["pi.things.store", 40, "f3a9699341f5ec02"],
			["pi.things.things", 10, "8babf0e131086fde"],
			["pi.things.request", 1, "2f4c086d9d5cdf8c"],
			["pi.things.request", 2, "7c10f7bf9f6544d0"],
			["pi.things.request-inbox", 1, "ed7deabb9ad9f234"],
			["pi.things.request-inbox", 2, "ec017cdc9bfeffa5"],
			["pi.things.session-requests", 1, "6b6d3dcc74f4ab49"],
			["pi.things.session-requests", 2, "02d47fc312e49534"],
			["pi.things.session-request-writes", 2, "7238513afb0fa3a9"],
			["pi.things.archived-list", 2, "24f9a72bd0638b38"],
			["pi.things.picker-list", 4, "66f1f23e33d2bdeb"],
			["pi.things.agents-picker", 3, "74e22928398e7f57"],
		]);
	});
});

// The lists' own sources (local contracts, `list-objects.ts`) change their declaration only with their version too:
// ERNDL-1547's row ticks changed the things lists' and `Locate`'s sources' members, so they moved to version 2; the
// archive list's rows moved its source to version 2; `Locate`'s source moved to version 3 with its answer's `group`,
// and to 4 with its share row narrowed; the picker's to 2 with its row's `rank` gone; the agents picker's is new; a
// row's `places` moved the things lists' sources to 5 and `Locate`'s to 7.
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
				["pi.things.located", 8, "a5c2120cce280749"],
				["pi.things.archived-rows", 2, "fdd1d5ae600e649d"],
				["pi.things.thing-rows", 5, "42cca4bb1f3ad22e"],
				["pi.things.managed-rows", 5, "42cca4bb1f3ad22e"],
				["pi.things.share-rows", 3, "57528afa75aaa383"],
				["pi.things.picker-rows", 4, "db3a56c805cc0199"],
				["pi.things.agent-rows", 2, "bf9ecb1fb9700d52"],
			],
		);
	});
});

// The `Workspace` object's own sources (local contracts, `workspace-object.ts`) likewise: the children's source moved
// to version 2 with a row's `leaf`, to 3 with a present row's own access.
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
				["pi.things.workspace-line", 2, "266f6634b6cc90df"],
				["pi.things.place-roles", 1, "0a3085388c19a3a1"],
				["pi.things.child-rows", 4, "bfb4c69d49cabe98"],
			],
		);
	});
});
