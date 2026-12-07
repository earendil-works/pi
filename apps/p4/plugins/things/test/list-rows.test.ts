// The things lists' rows carry the caller's ticks (`list-rows.ts`, target §14): each thing's row takes them from the
// answer that lets the caller in on it there (per kind, rung and audience, per-party rungs, a plugin role's union,
// sorted), with no second evaluation and no copy; a bare row of the management listing (not let in) carries one shared
// empty array; a Hide holder's hidden row the ticks it would have shown; `Locate`'s thing row the same, at its home too;
// a held list tells a role change that changes only the ticks.

import assert from "node:assert/strict";
import { describe, it, mock, type TestContext } from "node:test";
import {
	admin,
	editor,
	type FollowObserver,
	type KindName,
	type Party,
	participant,
	plugin,
	type Role,
	type TableItem,
	type ThingId,
	viewer,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type Caller, NO_KIND, sessionOf, sourceKey, WORKSPACE_KIND } from "../contract.ts";
import type { KindInfo } from "../kind.ts";
import { type ListReads, managedList, type ThingsFilter, thingsList } from "../list-rows.ts";
import type { ThingListRow } from "../lists.ts";
import { NOT_ASKED } from "../locate.ts";
import { locatedOf } from "../located.ts";
import { lookupOf } from "../lookup.ts";
import { WORKSPACE_ITEM } from "../workspace.ts";
import { BOARD_PATH, Board } from "./kinds.ts";
import { NO_FACTS, type ProbeKinds, probe, probeKinds } from "./world-probe.ts";

const forums = plugin("acme.forums");
const label = (key: string) => ({ namespace: "acme.forums", key, params: [] });
const Moderator = forums.role("moderator", { label: label("moderator") });

/** A forum thread: reading, posting, locking (Admin or Moderator), pinning (people at Editor, agents at Admin). */
const Thread = forums.thing("thread", {
	version: 1,
	ticks: {
		read: { label: label("read"), atLeast: viewer },
		post: { label: label("post"), atLeast: participant, gives: ["read"] },
		lock: { label: label("lock"), atLeast: [admin, Moderator], gives: ["post"] },
		pin: { label: label("pin"), atLeast: { people: editor, agents: admin }, gives: ["read"] },
	},
});

/** A kit: its ticks are the agents' only (a person manages it without being let in: a bare row). */
const Kit = forums.thing("kit", {
	version: 1,
	ticks: { run: { label: label("run"), for: "agents", atLeast: participant } },
});

const FORUMS_PATH = ids.pluginPath("acme-forums");

/** The probe's kinds with the thread and the kit beside the board. */
function kinds(): ProbeKinds {
	const table = new Map<KindName, TableItem<KindInfo>>([
		[Board.name, { plugin: BOARD_PATH, value: Board.info }],
		[Thread.name, { plugin: FORUMS_PATH, value: Thread.info }],
		[Kit.name, { plugin: FORUMS_PATH, value: Kit.info }],
		[WORKSPACE_KIND, WORKSPACE_ITEM],
	]);
	return {
		...probeKinds(),
		lookup: lookupOf(table, new Map()),
	};
}

const ADA = { kind: "person", person: ids.person("ada") } as const;
const BOB = { kind: "person", person: ids.person("bob") } as const;
const ALL: ThingsFilter = { kind: NO_KIND, from: "" };
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

/** An observer keeping the last rows it was told. */
function lastRows(): { readonly observer: FollowObserver<unknown>; rows: readonly ThingListRow[] } {
	const kept = {
		rows: [] as readonly ThingListRow[],
		observer: {
			advance: (call: { readonly kind: string; readonly value?: unknown }) => {
				if (call.kind === "value") kept.rows = call.value as readonly ThingListRow[];
			},
			end: () => {},
		} as FollowObserver<unknown>,
	};
	return kept;
}

/**
 * A probe with Pi › W, a session S right below W whose agents are `agents` (calling as `asAgents`), and helpers:
 * `thing` puts a thing of `kind` at a workspace, `role` a party's row, `ticks` each thing's ticks in a caller's things
 * list.
 */
async function world(t: TestContext) {
	const p = await probe(t, kinds());
	const [pi, w, s] = [ids.workspace("pi"), ids.workspace("w"), ids.workspace("s")];
	await p.write((tx) => {
		p.put.line(tx, pi);
		p.put.line(tx, w, pi);
		p.put.line(tx, s, w);
	});
	const thing = (id: string, kind: KindName, at: WorkspaceId) =>
		p.write((tx) => {
			tx.put(p.tables.things, {
				thing: ids.thing(id),
				kind,
				name: id,
				view: ids.view(""),
				madeBy: BY,
				madeByKey: sourceKey(BY),
				madeAt: ids.epochMs(0),
				fixed: false,
				...NO_FACTS,
			});
			tx.put(p.tables.places, { workspace: at, thing: ids.thing(id), kind });
		});
	const role = (at: ThingId | WorkspaceId, party: Party, given: Role, extras: readonly string[] = []) =>
		p.write((tx) => p.put.role(tx, at, party, given, extras));
	const reads = (): ListReads => p.world.listReads();
	const ticks = (caller: Caller, at: WorkspaceId = w) =>
		new Map(thingsList(reads(), at, caller, ALL).rows.map((row) => [row.thing, row.ticks] as const));
	const session = sessionOf(s);
	return {
		...p,
		pi,
		w,
		agents: { kind: "agent", session } as Party,
		asAgents: { kind: "agent", session } as Caller,
		thing,
		role,
		reads,
		ticks,
	};
}

describe("a thing row's ticks", () => {
	it("are the caller's per kind, rung and audience, each with what it gives, sorted", async (t) => {
		const { w, agents, asAgents, thing, role, ticks } = await world(t);
		await thing("b", Board.name, w);
		const b = ids.thing("b");
		const expected: Record<Exclude<Role, "none">, { people: string[]; agents: string[] }> = {
			viewer: { people: ["look", "read"], agents: ["read"] },
			participant: { people: ["look", "read", "write"], agents: ["bash", "read", "write"] },
			editor: { people: ["draw", "look", "read", "write"], agents: ["bash", "draw", "read", "write"] },
			admin: {
				people: ["draw", "look", "moderate", "read", "write"],
				agents: ["bash", "draw", "moderate", "read", "write"],
			},
		};
		for (const [rung, want] of Object.entries(expected)) {
			await role(w, ADA, rung as Role);
			await role(w, agents, rung as Role);
			assert.deepEqual([ticks(ADA).get(b), ticks(asAgents).get(b)], [want.people, want.agents], rung);
		}
	});

	it("follow per-party rungs and add a plugin role's ticks to the rung's", async (t) => {
		const { w, agents, asAgents, thing, role, ticks } = await world(t);
		await thing("th", Thread.name, w);
		const th = ids.thing("th");
		// Pin: people at Editor, agents at Admin.
		await role(w, ADA, "editor");
		await role(w, agents, "editor");
		assert.deepEqual(
			[ticks(ADA).get(th), ticks(asAgents).get(th)],
			[
				["pin", "post", "read"],
				["post", "read"],
			],
		);
		await role(w, agents, "admin");
		assert.deepEqual(ticks(asAgents).get(th), ["lock", "pin", "post", "read"]);
		// A Viewer who is a Moderator: Lock (and what it gives) beside Read.
		await role(w, BOB, "viewer", [Moderator.name]);
		assert.deepEqual(ticks(BOB).get(th), ["lock", "post", "read"]);
	});

	it("come from the one answer that lets the caller in: one evaluation per row, the answer's array itself", async (t) => {
		const { pi, w, thing, role, reads, world: engine } = await world(t);
		for (const id of ["b1", "b2", "b3"]) await thing(id, Board.name, w);
		await thing("up", Board.name, pi);
		await role(pi, ADA, "editor");
		const answers = mock.method(engine.rules, "thingAnswer");
		t.after(() => answers.mock.restore());
		for (const list of [thingsList, managedList]) {
			answers.mock.resetCalls();
			const { rows } = list(reads(), w, ADA, ALL);
			const calls = answers.mock.calls;
			assert.equal(rows.length, 4);
			assert.equal(calls.length, rows.length, `${list.name}: one answer per row`);
			const byThing = new Map(calls.map(({ arguments: [, thing], result }) => [thing, result?.ticks] as const));
			assert.ok(
				rows.every((row: ThingListRow) => row.ticks === byThing.get(row.thing)),
				`${list.name}: each row's ticks are its answer's array`,
			);
		}
	});

	it("are none on a bare row of the management listing, one array every bare row shares", async (t) => {
		const { w, thing, role, reads } = await world(t);
		await thing("k1", Kit.name, w);
		await thing("k2", Kit.name, w);
		// Ada, Editor: Move on what lives here, no tick on a kit (its ticks are the agents').
		await role(w, ADA, "editor");
		const { rows } = managedList(reads(), w, ADA, ALL);
		assert.deepEqual(
			rows.map(({ thing, letIn, ticks }) => [thing, letIn, ticks]),
			[
				[ids.thing("k1"), false, []],
				[ids.thing("k2"), false, []],
			],
		);
		assert.equal(rows[0]!.ticks, rows[1]!.ticks);
	});

	it("are on a Hide holder's hidden row those it would have shown (rule (c) through the place)", async (t) => {
		const { w, thing, role, reads, write, tables, put } = await world(t);
		const [quiet, open] = [ids.workspace("quiet"), ids.workspace("open")];
		await write((tx) => {
			put.line(tx, quiet, w);
			put.line(tx, open, w);
			tx.update(tables.workspaces, { workspace: quiet }, { showsThings: false });
		});
		await thing("b", Board.name, w);
		// Viewer where it lives, Editor (Hide, for people) at both places below: Participant on it through them.
		await role(w, ADA, "viewer");
		await role(quiet, ADA, "editor");
		await role(open, ADA, "editor");
		const row = (at: WorkspaceId) => {
			const [found] = thingsList(reads(), at, ADA, ALL).rows;
			return [found?.hidden, found?.ticks];
		};
		assert.deepEqual(
			[row(quiet), row(open)],
			[
				[true, ["look", "read", "write"]],
				[false, ["look", "read", "write"]],
			],
		);
	});

	it("are on Locate's thing row, also at a thing's home for a caller let in by a row on it alone", async (t) => {
		const { pi, w, thing, role, reads } = await world(t);
		await thing("b", Board.name, w);
		const b = ids.thing("b");
		await role(pi, ADA, "editor");
		// Bob: a row on the thing only (an invite to it), nothing at W.
		await role(b, BOB, "viewer");
		const located = (asker: Caller) => {
			const { value } = locatedOf(reads(), { ...NOT_ASKED, workspace: w, thing: b, asker });
			return value.kind === "ready" && value.placement === "here" ? value.row.ticks : value.kind;
		};
		assert.deepEqual(
			[located(ADA), located(BOB)],
			[
				["draw", "look", "read", "write"],
				["look", "read"],
			],
		);
	});

	it("are told to a held list when a role change changes only them", async (t) => {
		const { w, thing, role, world: engine } = await world(t);
		await thing("b", Board.name, w);
		await role(w, ADA, "viewer");
		const kept = lastRows();
		const held = (await engine.attachList({ list: "things", workspace: w, asker: ADA, ...ALL }, kept.observer))!;
		t.after(() => held.detach());
		assert.deepEqual(
			(held.value as readonly ThingListRow[]).map(({ ticks }) => ticks),
			[["look", "read"]],
		);
		await role(w, ADA, "editor");
		assert.deepEqual(
			kept.rows.map(({ ticks }) => ticks),
			[["draw", "look", "read", "write"]],
		);
	});
});
