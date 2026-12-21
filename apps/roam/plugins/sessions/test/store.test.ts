// The agent thing's store (target §9; ERNDL-1250 tests 6 and 7): A's row written by its `making` with the resolved
// location (nothing made on disk; nowhere is none), a person's recent folders (the sessions they made or moved, per
// machine, newest first, five kept, a tie by code point), its removal with its session through the hook, after the
// worker's data went (a failing removal keeps its rows, so the hook's retry finds the session), and the worker's
// reports through the fence: an older worker's or an applied `seq` is stale (also when the worker is replaced between
// the body and the commit's step), a new worker starts whole, the same one applies only the next change, a whole report
// replaces what it no longer names, a report writes only the fence and the observed columns (the worker's count as
// given; pending while at work, a task can run or a wake is set), the times only move forward, an ended
// conversation's row and choices go, and a report after A went is `gone`; the things a stored choice names (a
// location's machine, a model's provider) follow every write of either and go with their rows, read by the thing and by the session; a store written before
// home was the default (frozen version 1 definitions of the defaults' and A's tables) opens with today's code, its rows
// read as written; and one written before Windows folders (the location columns' version 1) reads its POSIX folders as
// written and stores a Windows folder beside them; one written before scratch folders (the defaults' cells at version
// 2) reads a folder as a folder choice, its `null` as it was, and stores a scratch choice naming its machine; one
// written before the subagents list (conversations at version 3)
// lists its subagents by each row's own name, also when restored from a backup taken before; one written before
// `active` (agents at version 4) reads its rows with no task that can run, their pending kept until a report.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { StatementSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import type { EntryId } from "@earendil-works/pi-durable";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type Host,
	int,
	json,
	method,
	nul,
	obj,
	openStore,
	opt,
	type PiRoamPrincipal,
	type PluginFacet,
	Server,
	type SessionId,
	sqliteBackend,
	str,
	union,
	ViewId,
} from "@earendil-works/pi-roam/v1";
import { type MachineId, MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { type ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import {
	callerKey,
	FileSystemSyncRemote,
	NodeExecutionEnv,
	openNodeSqliteDatabase,
} from "@earendil-works/pi-roam/v1/server";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { restoreServerStore } from "../../../test/server-restore.ts";
import { THINGS } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import {
	AgentKind,
	type AgentThingId,
	type ConversationInfo,
	type RunState,
	RunState as RunStateSchema,
	SessionDefaultsKind,
} from "../contract.ts";
import { RowsV1 as DefaultsRowsV1, RowsV2 as DefaultsRowsV2, DefaultsStore } from "../defaults.ts";
import type { Report } from "../own.ts";
import { sessionsPlugin } from "../plugin.ts";
import sessionsFacet from "../server.ts";
import { AgentStore, fence } from "../store.ts";
import {
	AgentsV2,
	AgentsV3,
	AgentsV4,
	ConversationsV1,
	ConversationsV2,
	ConversationsV3,
	Settings,
	SettingsV1,
	SettingsV2,
} from "../tables.ts";
import { SESSIONS, type SessionsServer, sessionsServer, storeBase } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

const IDLE: RunState = { kind: "idle" };
const BUSY: RunState = { kind: "busy" };

/** Agent things and sessions the store is given directly (no session made). */
const A1 = ids.thing("a1", AgentKind);
const A2 = ids.thing("a2", AgentKind);
const S1 = ids.session("s1");
const S2 = ids.session("s2");

/** A conversation as a report names it. */
const conversation = (key: ConversationKey, run: RunState = IDLE, lastActivity = 1): ConversationInfo => ({
	conversation: key,
	name: key === ROOT_CONVERSATION ? "main" : `sub ${key}`,
	model: null,
	location: null,
	run,
	lastActivityAt: ids.epochMs(lastActivity),
});

/** A whole report of `seq`. */
const whole = (seq: number, more: Partial<Extract<Report, { kind: "whole" }>> = {}): Report => ({
	kind: "whole",
	seq,
	run: IDLE,
	busy: 0,
	conversations: [conversation(ROOT_CONVERSATION)],
	lastMessageAt: ids.epochMs(0),
	answeredAt: ids.epochMs(0),
	wakeAt: null,
	active: false,
	...more,
});

/** A changes report of `seq`. */
const changes = (seq: number, more: Partial<Extract<Report, { kind: "changes" }>> = {}): Report => ({
	kind: "changes",
	seq,
	...more,
});

/** Session `session`'s worker `incarnation` reports `report`; the kind of what the store answered. */
async function report(session: SessionId, incarnation: string, value: Report) {
	return (await s.store.report({ session, incarnation, report: value }, context)).kind;
}

/** Agent thing `agent`'s row now. */
async function row(agent: AgentThingId) {
	return (await s.store.agents.one.page({ agentThing: agent }, 1, context)).items[0];
}

/** Agent thing `agent`'s reported conversations' keys, newest first. */
async function conversations(agent: AgentThingId) {
	return (await s.store.conversations.ofAgentThing.page({ agentThing: agent }, 100, context)).items.map(
		({ conversation }) => conversation,
	);
}

describe("A's row", () => {
	it("names Durable's root main at the make; setMain moves it, a report never", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		assert.equal((await row(agent))?.main, ROOT_CONVERSATION, "a new session's main conversation: the root");
		const moved = ids.conversation("7");
		await s.store.setMain({ agentThing: agent, conversation: moved }, context);
		assert.equal((await row(agent))?.main, moved, "the main conversation setMain names");
		s.current.set(session, "w1");
		await report(session, "w1", whole(1));
		assert.equal((await row(agent))?.main, moved, "a report keeps it");
	});

	it("is written by A's making with the session's resolved start values: nowhere is none", async () => {
		const session = await s.session("Robot", { location: null, model: null });
		const agent = await s.agentOf(session);
		const found = await row(agent);
		assert.deepEqual(
			[found?.session, found?.location, found?.model, found?.incarnation, found?.seq, found?.run],
			[session, null, null, "", 0, IDLE],
		);
	});

	it("writes the location as resolved; nothing is made on disk", async () => {
		const location = { machine: ids.thing("m1", MachineV1), folder: ids.folder(join(s.home, "not-made")) };
		await s.store.insert({ agentThing: A1, session: S1, model: null, location, standIn: "" }, context);
		assert.deepEqual((await row(A1))?.location, location);
		await assert.rejects(stat(location.folder), { code: "ENOENT" });
	});
});

describe("a person's recent folders", () => {
	const ANN = ids.person("ann");
	const BOB = ids.person("bob");
	const M1 = ids.thing("m1", MachineV1);
	const M2 = ids.thing("m2", MachineV1);
	/** Folder `name` on machine `machine`. */
	const at = (name: string, machine = M1) => ({ machine, folder: ids.folder(`/${name}`) });
	/** `person`'s recent folders on `machine`, newest first. */
	const recent = async (person = ANN, machine = M1) =>
		(await s.store.recent.ofMachine.page({ person, machine }, 10, context)).items;
	let made = 0;
	/**
	 * A's row for a session at `location`, made a millisecond after the last (a clock the case moves: two makes never
	 * share a time), then its `made` for `person` (none: an agent or server code made it; `held`: not yet); answers A
	 * and its `made`, to call (again: a retry, or late).
	 */
	const insert = async (location: ReturnType<typeof at> | null, person?: typeof ANN, held = false) => {
		const agentThing = ids.thing(`r${++made}`, AgentKind);
		mock.timers.tick(1);
		await s.store.insert(
			{ agentThing, session: ids.session(`r${made}`), model: null, location, standIn: "" },
			context,
		);
		const remember = async () => {
			if (person !== undefined && location !== null)
				await s.store.remember({ agentThing, person, location }, context);
		};
		if (!held) await remember();
		return { agentThing, remember };
	};

	beforeEach(() => mock.timers.enable({ apis: ["Date"], now: 1_000 }));
	afterEach(() => mock.timers.reset());

	it("are the folders of the sessions a person made, per machine, newest first; none for others' makes", async () => {
		await insert(at("a"), ANN);
		await insert(at("b"), ANN);
		await insert(at("c", M2), ANN);
		await insert(at("d"), BOB);
		await insert(at("e"));
		await insert(null, ANN);
		await s.store.remember({ agentThing: ids.thing("gone", AgentKind), person: ANN, location: at("x") }, context);
		assert.deepEqual(await recent(), ["/b", "/a"], "Ann's makes on m1, newest first");
		assert.deepEqual(await recent(ANN, M2), ["/c"]);
		assert.deepEqual(await recent(BOB), ["/d"]);
	});

	it("keep the five newest per person and machine: a folder used again moves first, the oldest goes past five", async () => {
		for (const name of ["a", "b", "c", "d", "e"]) await insert(at(name), ANN);
		await insert(at("a"), ANN);
		assert.deepEqual(await recent(), ["/a", "/e", "/d", "/c", "/b"], "used again: first, nothing dropped");
		await insert(at("f"), ANN);
		assert.deepEqual(await recent(), ["/f", "/a", "/e", "/d", "/c"], "the oldest went past five");
		await insert(at("g", M2), ANN);
		assert.equal((await recent()).length, 5, "another machine's keeps its own five");
	});

	// Astra, round 2: a retried `made` promoted an older make above a newer one.
	it("are the make's own use: a make recorded again changes nothing, an older one arriving late evicts nothing", async () => {
		const late = await insert(at("late"), ANN, true);
		const first = await insert(at("a"), ANN);
		await insert(at("b"), ANN);
		await first.remember();
		assert.deepEqual(await recent(), ["/b", "/a"], "a repeated make keeps its place");
		for (const name of ["c", "d", "e"]) await insert(at(name), ANN);
		await late.remember();
		assert.deepEqual(await recent(), ["/e", "/d", "/c", "/b", "/a"], "an older make arriving late evicts nothing");
	});

	// Page audit round 2 (sessions-subagents-1 M1): a use in the oldest's millisecond that the read order ranks above it
	// (the later folder name first) was dropped.
	it("keep a use in the oldest's millisecond that their order ranks above it, in the oldest's place", async () => {
		const first = await insert(at("a"), ANN);
		for (const name of ["b", "c", "d", "e"]) await insert(at(name), ANN);
		await s.store.remember({ agentThing: first.agentThing, person: ANN, location: at("z") }, context);
		assert.deepEqual(await recent(), ["/e", "/d", "/c", "/b", "/z"]);
		await s.store.remember({ agentThing: first.agentThing, person: ANN, location: at("0") }, context);
		assert.deepEqual(await recent(), ["/e", "/d", "/c", "/b", "/z"], "ranked below the oldest: not kept");
	});

	// SQLite orders text by code point, JavaScript's `<` by UTF-16 unit: a folder past the Basic Plane sorts the other
	// way.
	it("rank a tie in the oldest's millisecond by code point, as the read orders them", async () => {
		const { agentThing } = await insert(null);
		const used = (folder: string) => s.store.moveLocation({ agentThing, location: at(folder), person: ANN }, context);
		for (const name of ["\uf900", "\u{20004}", "\u{20003}", "\u{20002}", "\u{20001}", "\u{20000}"]) await used(name);
		assert.deepEqual(
			await recent(),
			["/\u{20004}", "/\u{20003}", "/\u{20002}", "/\u{20001}", "/\u{20000}"],
			"the use ranked above the oldest kept, the oldest out",
		);
	});

	// Astra, round 2: the make's `made` read the session's location then, so a move meanwhile replaced the folder made in.
	it("keep a make's own folder when the session moved before its `made` ran: the move a use of its mover's", async () => {
		const mine = await insert(at("original"), ANN, true);
		mock.timers.tick(1);
		await s.store.moveLocation({ agentThing: mine.agentThing, location: at("moved"), person: ANN }, context);
		await mine.remember();
		assert.deepEqual(await recent(), ["/moved", "/original"], "Ann's move and Ann's make, each at its own time");
		const bobs = await insert(at("bob-made"), ANN, true);
		mock.timers.tick(1);
		await s.store.moveLocation({ agentThing: bobs.agentThing, location: at("bob-moved"), person: BOB }, context);
		await bobs.remember();
		assert.deepEqual(await recent(), ["/bob-made", "/moved", "/original"], "Bob's move is none of Ann's");
		assert.deepEqual(await recent(BOB), ["/bob-moved"]);
	});

	it("follow a person's move of a session or a conversation, never an agent's", async () => {
		await s.store.insert({ agentThing: A1, session: S1, model: null, location: null, standIn: "" }, context);
		mock.timers.tick(1);
		await s.store.moveLocation({ agentThing: A1, location: at("moved"), person: ANN }, context);
		mock.timers.tick(1);
		await s.store.moveLocation(
			{ agentThing: A1, conversation: ROOT_CONVERSATION, location: at("conv"), person: ANN },
			context,
		);
		await s.store.moveLocation({ agentThing: A1, location: at("agent's") }, context);
		await s.store.moveLocation({ agentThing: A1, location: null, person: ANN }, context);
		assert.deepEqual(await recent(), ["/conv", "/moved"], "a person's moves, not an agent's");
	});
});

describe("removing A", () => {
	it("goes with its session: the removal runs A's deleted, the worker's data and A's rows go", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await s.n.things.removeWorkspace({ workspace: session }, context);
		await eventually(
			async () => [s.removed(), await row(agent)] as const,
			([removed, found]) => removed.includes(session) && found === undefined,
		);
	});

	it("is tried again after a failing runner: A's rows stay until the worker's data went", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const runner = s.runners.at(-1)!;
		runner.failing.add(session);
		await s.n.things.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => runner.attempts.filter((id) => id === session).length,
			(count) => count > 0,
		);
		assert.ok((await row(agent)) !== undefined, "A's rows kept while the worker's data is there");
		runner.failing.delete(session);
		await eventually(
			() => row(agent),
			(found) => found === undefined,
		);
		assert.ok(s.removed().includes(session));
	});

	it("removes the worker's data first, then A's rows; a failing removal keeps them for the retry", async () => {
		await s.store.insert({ agentThing: A1, session: S1, model: null, location: null, standIn: "" }, context);
		const runner = s.runners.at(-1)!;
		runner.failing.add(ids.session("s1"));
		await assert.rejects(s.store.remove({ agentThing: A1 }, context));
		assert.ok((await row(A1)) !== undefined);
		runner.failing.delete(ids.session("s1"));
		await s.store.remove({ agentThing: A1 }, context);
		assert.deepEqual([runner.removed, await row(A1)], [["s1"], undefined]);
		// Again: nothing left to do.
		await s.store.remove({ agentThing: A1 }, context);
		assert.deepEqual(runner.removed, ["s1"]);
	});

	it("leaves nothing a late report or choice could write", async () => {
		await s.store.insert({ agentThing: A1, session: S1, model: null, location: null, standIn: "" }, context);
		await s.store.remove({ agentThing: A1 }, context);
		s.current.set(S1, "w1");
		assert.equal(await report(S1, "w1", whole(1)), "gone");
		await s.store.setModel({ agentThing: A1, model: null }, context);
		assert.equal(await row(A1), undefined);
	});
});

describe("the fence", () => {
	it("decides by the base's current worker, the stored incarnation and seq", () => {
		const stored = { incarnation: "w1", seq: 5 };
		assert.equal(fence(stored, "w1", { kind: "changes", seq: 6 }, false), "stale");
		assert.equal(fence(stored, "w2", { kind: "changes", seq: 1 }, true), "sendWhole");
		assert.equal(fence(stored, "w2", { kind: "whole", seq: 1 }, true), "apply");
		assert.equal(fence(stored, "w1", { kind: "changes", seq: 5 }, true), "behind");
		assert.equal(fence(stored, "w1", { kind: "whole", seq: 4 }, true), "behind");
		assert.equal(fence(stored, "w1", { kind: "changes", seq: 7 }, true), "sendWhole");
		assert.equal(fence(stored, "w1", { kind: "changes", seq: 6 }, true), "apply");
		assert.equal(fence(stored, "w1", { kind: "whole", seq: 9 }, true), "apply");
	});

	it("applies a new worker's whole report, then its changes in seq order; behind and gaps change nothing", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		assert.equal(await report(session, "w1", changes(1, { busy: 1 })), "sendWhole");
		assert.equal((await row(agent))?.seq, 0);
		assert.equal(await report(session, "w1", whole(1)), "applied");
		assert.equal(await report(session, "w1", changes(2, { busy: 1, run: BUSY })), "applied");
		assert.equal(await report(session, "w1", changes(2, { busy: 0 })), "behind");
		assert.equal(await report(session, "w1", changes(4, { busy: 0 })), "sendWhole");
		assert.deepEqual([(await row(agent))?.busy, (await row(agent))?.seq], [1, 2]);
		assert.equal(await report(session, "w1", changes(3, { busy: 0, run: IDLE })), "applied");
		assert.deepEqual([(await row(agent))?.busy, (await row(agent))?.run], [0, IDLE]);
	});

	it("refuses an older worker's report once its successor is current, and any report while none is", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		assert.equal(await report(session, "w1", whole(1)), "applied");
		s.current.set(session, "w2");
		assert.equal(await report(session, "w2", whole(1, { busy: 2 })), "applied");
		// The old worker's report, delivered after its successor's: refused, nothing written.
		assert.equal(await report(session, "w1", changes(2, { busy: 0 })), "stale");
		assert.deepEqual([(await row(agent))?.incarnation, (await row(agent))?.busy], ["w2", 2]);
		s.current.delete(session);
		assert.equal(await report(session, "w2", changes(2, { busy: 0 })), "stale");
		assert.equal((await row(agent))?.busy, 2);
	});

	it("decides again in the commit's step: a worker replaced between the body and the commit is refused", async (t) => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		// The body reads the base's record first (w1), the commit's step next (w2: the worker was replaced in between).
		const get = t.mock.method(s.current, "get", () => (get.mock.callCount() === 0 ? "w1" : "w2"));
		assert.equal(await report(session, "w1", whole(1, { busy: 1 })), "stale");
		assert.equal(get.mock.callCount(), 2);
		assert.deepEqual([(await row(agent))?.seq, (await row(agent))?.busy], [0, 0]);
	});

	it("keeps its decision across a restart: the stored incarnation and seq, nothing in memory", async () => {
		const session = await s.session("Robot");
		s.current.set(session, "w1");
		assert.equal(await report(session, "w1", whole(1)), "applied");
		await s.n.world.reload("pi.sessions", context);
		assert.equal(await report(session, "w1", changes(1)), "behind");
		assert.equal(await report(session, "w1", changes(2)), "applied");
	});

	it("answers the current worker's report at or below the last seq behind, with that seq: a whole one after it applies", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		for (let seq = 1; seq <= 5; seq++) assert.equal(await report(session, "w1", whole(seq, { busy: 1 })), "applied");
		// The same worker's reporter started again (its facet reloaded): it counts from 1.
		const restarted = whole(1, { busy: 0, wakeAt: ids.epochMs(900) });
		assert.deepEqual(await s.store.report({ session, incarnation: "w1", report: restarted }, context), {
			kind: "behind",
			seq: 5,
		});
		assert.deepEqual([(await row(agent))?.busy, (await row(agent))?.wakeAt], [1, 0]);
		assert.equal(await report(session, "w1", { ...restarted, seq: 6 }), "applied");
		// The old reporter's report still under way arrives last: behind, the restarted one's stands.
		assert.equal(await report(session, "w1", changes(6, { busy: 3 })), "behind");
		assert.deepEqual([(await row(agent))?.busy, (await row(agent))?.wakeAt, (await row(agent))?.seq], [0, 900, 6]);
	});
});

describe("applying a report", () => {
	it("writes only the fence and the observed columns, never a choice", async (t) => {
		const session = await s.session("Robot");
		s.current.set(session, "w1");
		const run = StatementSync.prototype.run;
		const updates: string[] = [];
		t.mock.method(StatementSync.prototype, "run", function (this: StatementSync, ...args: Parameters<typeof run>) {
			if (this.sourceSQL.startsWith("UPDATE") && this.sourceSQL.includes("pi.sessions.agents"))
				updates.push(this.sourceSQL);
			return run.apply(this, args);
		});
		await report(session, "w1", whole(1, { busy: 1 }));
		assert.ok(updates.length > 0);
		assert.doesNotMatch(updates.join("\n"), /"(model|location|session|createdAt)"\s*=/);
	});

	it("keeps the worker's count of conversations at work", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		await report(session, "w1", whole(1, { busy: 2 }));
		assert.equal((await row(agent))?.busy, 2);
		await report(session, "w1", changes(2, { lastMessageAt: ids.epochMs(5) }));
		assert.equal((await row(agent))?.busy, 2);
		await report(session, "w1", whole(3));
		assert.equal((await row(agent))?.busy, 0);
	});

	it("whole: replaces the conversations, removing those it no longer names with their choices", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		await report(
			session,
			"w1",
			whole(1, {
				conversations: [conversation(ids.conversation("1"), IDLE, 1), conversation(ids.conversation("7"), IDLE, 2)],
			}),
		);
		await s.store.setModel({ agentThing: agent, conversation: ids.conversation("7"), model: null }, context);
		assert.deepEqual(await conversations(agent), ["7", "1"]);
		s.current.set(session, "w2");
		await report(session, "w2", whole(1, { conversations: [conversation(ids.conversation("1"), IDLE, 3)] }));
		assert.deepEqual(await conversations(agent), ["1"]);
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, []);
	});

	it("changes: updates the listed conversations, removes the ended ones with their choices", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		// A conversation the worker reports and no registry row names (a branch of the session's tree): a report ends it.
		await report(
			session,
			"w1",
			whole(1, { conversations: [conversation(ROOT_CONVERSATION), conversation(ids.conversation("9"))] }),
		);
		await report(session, "w1", changes(2, { conversations: [conversation(ids.conversation("9"), BUSY, 5)] }));
		await s.store.setCompaction(
			{ agentThing: agent, conversation: ids.conversation("9"), compaction: null },
			context,
		);
		assert.deepEqual(await conversations(agent), ["9", "1"]);
		await report(session, "w1", changes(3, { ended: [ids.conversation("9")] }));
		assert.deepEqual(await conversations(agent), ["1"]);
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, []);
	});

	it("never writes a choice, and its times only move forward", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const model = { provider: ids.thing("p1", ModelProviderV2), model: ids.model("m1"), thinking: "high" } as const;
		await s.store.setModel({ agentThing: agent, model }, context);
		await s.store.moveLocation(
			{ agentThing: agent, location: { machine: ids.thing("m1", MachineV1), folder: ids.folder("/w") } },
			context,
		);
		s.current.set(session, "w1");
		await report(session, "w1", whole(1, { lastMessageAt: ids.epochMs(20), answeredAt: ids.epochMs(10) }));
		await report(session, "w1", changes(2, { lastMessageAt: ids.epochMs(5), answeredAt: ids.epochMs(3) }));
		const found = await row(agent);
		assert.deepEqual(
			[found?.model, found?.location, found?.lastMessageAt, found?.answeredAt],
			[model, { machine: ids.thing("m1", MachineV1), folder: ids.folder("/w") }, 20, 10],
		);
	});

	it("keeps the next wake (none: 0); pending while at work or a wake is set", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const pending = async () => (await s.store.agents.pending.page({}, 10, context)).items.map((r) => r.agentThing);
		s.current.set(session, "w1");
		await report(session, "w1", whole(1, { busy: 1, wakeAt: ids.epochMs(500) }));
		assert.deepEqual([(await row(agent))?.wakeAt, await pending()], [500, [agent]]);
		await report(session, "w1", changes(2, { busy: 0 }));
		assert.deepEqual(await pending(), [agent], "a wake set keeps it pending");
		await report(session, "w1", changes(3, { wakeAt: null }));
		assert.deepEqual([(await row(agent))?.wakeAt, await pending()], [0, []]);
		await report(session, "w1", changes(4, { busy: 1 }));
		assert.deepEqual(await pending(), [agent], "work in the foreground makes it pending");
	});

	it("is pending while Durable has a task that can run, also outside a run; a report leaving it out keeps it", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const pending = async () => (await s.store.agents.pending.page({}, 10, context)).items.map((r) => r.agentThing);
		s.current.set(session, "w1");
		await report(session, "w1", whole(1));
		assert.deepEqual(await pending(), []);
		// A compaction asked by hand on an idle conversation: no run, no wake, a task.
		await report(session, "w1", changes(2, { active: true }));
		assert.deepEqual(await pending(), [agent], "a task that can run makes it pending");
		await report(session, "w1", changes(3, { lastMessageAt: ids.epochMs(5) }));
		assert.deepEqual(await pending(), [agent], "a report leaving `active` out keeps it");
		await report(session, "w1", changes(4, { active: false }));
		assert.deepEqual(await pending(), [], "no task, no run, no wake: not pending");
		await report(session, "w1", whole(5, { active: true }));
		assert.deepEqual(await pending(), [agent], "a whole report carries it too");
	});
});

describe("choices", () => {
	it("store a conversation's compaction set and cleared, an untouched one as unset", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await s.store.setCompaction(
			{ agentThing: agent, conversation: ROOT_CONVERSATION, compaction: { reserveTokens: 100 } },
			context,
		);
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, [
			{ conversation: ROOT_CONVERSATION, compaction: { reserveTokens: 100 } },
		]);
		await s.store.setCompaction({ agentThing: agent, conversation: ROOT_CONVERSATION, compaction: null }, context);
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, [
			{ conversation: ROOT_CONVERSATION, compaction: null },
		]);
	});

	it("refuse a conversation the worker never reported; the main one is always there", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await assert.rejects(
			s.store.setModel({ agentThing: agent, conversation: ids.conversation("5"), model: null }, context),
			/no conversation 5/,
		);
		await s.store.setModel({ agentThing: agent, conversation: ROOT_CONVERSATION, model: null }, context);
	});

	it("take the main conversation A's row names, before any report names it; the root once main moved is refused", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		const moved = ids.conversation("7");
		await report(session, "w1", whole(1, { conversations: [] }));
		await s.store.setMain({ agentThing: agent, conversation: moved }, context);
		await s.store.setModel({ agentThing: agent, conversation: moved, model: null }, context);
		await assert.rejects(
			s.store.setModel({ agentThing: agent, conversation: ROOT_CONVERSATION, model: null }, context),
			/no conversation 1/,
			"the root is a conversation like any other once main moved off it",
		);
	});

	it("move the session's default with the main conversation, as A's row names it in the write; another alone", async () => {
		// Opus, ERNDL-1769 round 2: the store decides by the row's `main`, never a caller's copy of it.
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const [main, sub] = [ids.conversation("7"), ids.conversation("8")];
		await s.store.setMain({ agentThing: agent, conversation: main }, context);
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
		const at = (folder: string) => ({ machine: ids.thing("m1", MachineV1), folder: ids.folder(folder) });
		const defaultOf = async () => (await row(agent))?.location;
		await s.store.moveLocation({ agentThing: agent, conversation: main, location: at("/main") }, context);
		assert.deepEqual(await defaultOf(), at("/main"), "the main conversation's move is the session's");
		await s.store.moveLocation({ agentThing: agent, conversation: sub, location: at("/sub") }, context);
		assert.deepEqual(await defaultOf(), at("/main"), "a subagent's move is its own");
	});

	// One write for both: an edit can't leave the default and the main conversation on different models.
	it("set the session's default model with the main conversation's, in the one write; a subagent's alone", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const [main, sub] = [ids.conversation("7"), ids.conversation("8")];
		await s.store.setMain({ agentThing: agent, conversation: main }, context);
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
		const model = (id: string) => ({
			provider: ids.thing("p", ModelProviderV2),
			model: ids.model(id),
			thinking: "off" as const,
		});
		const choices = async () => (await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items;
		await s.store.setModel({ agentThing: agent, conversation: main, model: model("main") }, context);
		assert.deepEqual((await row(agent))?.model, model("main"), "the main conversation's model is the session's");
		assert.deepEqual(
			(await choices()).find((each) => each.conversation === main)?.model,
			model("main"),
			"and its own",
		);
		await s.store.setModel({ agentThing: agent, conversation: sub, model: model("sub") }, context);
		assert.deepEqual((await row(agent))?.model, model("main"), "a subagent's model is its own");
	});

	it("drop a conversation's move with null: it follows its owner again", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const at = { machine: ids.thing("m1", MachineV1), folder: ids.folder("/w") };
		await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location: at }, context);
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, [
			{ conversation: ROOT_CONVERSATION, location: at },
		]);
		await s.store.moveLocation({ agentThing: agent, conversation: ROOT_CONVERSATION, location: null }, context);
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, []);
	});
});

describe("a subagent's tools and archive", () => {
	it("register a subagent with its first choices in one write: its name unique, known before any report", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const sub = ids.conversation("7");
		await s.store.addAgent(
			{ agentThing: agent, agent: { conversation: sub, name: "reviewer", tools: ["read"] } },
			context,
		);
		const rows = async () => (await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items;
		assert.deepEqual(await rows(), [{ conversation: sub, name: "reviewer", tools: ["read"] }], "the registry's row");
		await s.store.setModel({ agentThing: agent, conversation: sub, model: null }, context);
		await assert.rejects(
			s.store.addAgent(
				{ agentThing: agent, agent: { conversation: ids.conversation("8"), name: "reviewer" } },
				context,
			),
			/a subagent named reviewer exists already/,
		);
		await s.store.setTools({ agentThing: agent, conversation: sub, tools: null }, context);
		assert.deepEqual(
			await rows(),
			[{ conversation: sub, name: "reviewer", model: null, tools: null }],
			"a subagent's row stays with its name",
		);
	});

	// The main conversation's row is named `main`: the subagents' list tells subagents by that name (Conversations v4).
	it("register no subagent named main; a forked one is listed forked", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		await assert.rejects(
			s.store.addAgent({ agentThing: agent, agent: { conversation: ids.conversation("7"), name: "main" } }, context),
			/can't be named main/,
		);
		await s.store.addAgent(
			{ agentThing: agent, agent: { conversation: ids.conversation("8"), name: "fork", forkedAt: 3 as EntryId } },
			context,
		);
		const listed = (await s.store.subagents.of.page({ agentThing: agent, archived: false }, 10, context)).items;
		assert.deepEqual(
			listed.map(({ name, forked }) => [name, forked]),
			[["fork", true]],
		);
	});

	it("are never removed by a report, nor is the main conversation: a whole one sent before them, a change ending them", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		// Built before the registration and the move of main reached the worker: it names the root alone.
		const stale = whole(1);
		const sub = ids.conversation("7");
		const branch = ids.conversation("9");
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer", tools: [] } }, context);
		await s.store.setMain({ agentThing: agent, conversation: branch }, context);
		assert.equal(await report(session, "w1", stale), "applied");
		const rows = async () => (await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items;
		assert.deepEqual(
			await rows(),
			[{ conversation: sub, name: "reviewer", tools: [] }],
			"the registry and its allowlist",
		);
		assert.deepEqual((await conversations(agent)).toSorted(), [ROOT_CONVERSATION, sub, branch].toSorted());
		await report(session, "w1", changes(2, { ended: [sub, branch, ROOT_CONVERSATION] }));
		assert.deepEqual((await conversations(agent)).toSorted(), [sub, branch].toSorted(), "only the old root ends");
		assert.deepEqual(await rows(), [{ conversation: sub, name: "reviewer", tools: [] }]);
	});

	it("are never main: setMain refuses a registered subagent", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const sub = ids.conversation("7");
		await s.store.addAgent({ agentThing: agent, agent: { conversation: sub, name: "reviewer" } }, context);
		await assert.rejects(
			s.store.setMain({ agentThing: agent, conversation: sub }, context),
			/is a subagent: it can't be main/,
			"a subagent is never main",
		);
		assert.equal((await row(agent))?.main, ROOT_CONVERSATION);
	});

	it("keep a tools allowlist as a choice; null is a choice too (everything again)", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		const sub = ids.conversation("7");
		await report(session, "w1", whole(1, { conversations: [conversation(ROOT_CONVERSATION), conversation(sub)] }));
		await s.store.setTools(
			{ agentThing: agent, conversation: sub, tools: ["read", "pi__markdown_documents__document"] },
			context,
		);
		const rows = async () => (await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items;
		assert.deepEqual(await rows(), [{ conversation: sub, tools: ["read", "pi__markdown_documents__document"] }]);
		await s.store.setTools({ agentThing: agent, conversation: sub, tools: null }, context);
		assert.deepEqual(await rows(), [{ conversation: sub, tools: null }]);
	});

	it("archive a reported subagent, never the main conversation nor an unknown one", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		const sub = ids.conversation("7");
		await report(session, "w1", whole(1, { conversations: [conversation(ROOT_CONVERSATION), conversation(sub)] }));
		await assert.rejects(
			s.store.archive({ agentThing: agent, conversation: ROOT_CONVERSATION, archived: true }, context),
			/main conversation can't be archived/,
		);
		await assert.rejects(
			s.store.archive({ agentThing: agent, conversation: ids.conversation("9"), archived: true }, context),
			/no conversation 9/,
		);
		await s.store.archive({ agentThing: agent, conversation: sub, archived: true }, context);
		const archived = async () => (await s.store.archivedKeys.of.page({ agentThing: agent }, 10, context)).items;
		assert.deepEqual(await archived(), [sub]);
		assert.deepEqual(await conversations(agent), [ROOT_CONVERSATION]);
		await report(
			session,
			"w1",
			whole(2, { conversations: [conversation(ROOT_CONVERSATION), conversation(sub, IDLE, 7)] }),
		);
		assert.deepEqual(await archived(), [sub], "a whole report keeps it archived");
		await report(session, "w1", whole(3, { conversations: [conversation(ROOT_CONVERSATION)] }));
		assert.deepEqual(await archived(), [], "an ended one leaves the fold, its choice with it");
		assert.deepEqual((await s.store.settings.ofAgentThing.page({ agentThing: agent }, 10, context)).items, []);
	});
});

describe("the things a choice names", () => {
	const at = (machine: string) => ({ machine: ids.thing(machine, MachineV1), folder: ids.folder("/w") });
	const model = (provider: string) => ({
		provider: ids.thing(provider, ModelProviderV2),
		model: ids.model("m"),
		thinking: "off" as const,
	});
	/** The stored choices naming one of `named` (A's and the conversations', by machine and by provider), sorted. */
	const naming = async (named: string[]) => {
		const things = named.map((thing) => ids.thing(thing));
		const lines: string[] = [];
		for (const [where, queries] of [
			["a", s.store.agentChoices],
			["c", s.store.settingChoices],
		] as const) {
			for (const { session, machine } of (await queries.byMachine.page({ things }, 100, context)).items) {
				lines.push(`${where} ${session} location ${machine}`);
			}
			for (const { session, provider } of (await queries.byProvider.page({ things }, 100, context)).items) {
				lines.push(`${where} ${session} model ${provider}`);
			}
		}
		return lines.sort();
	};

	it("follow every write of a model or a location: A's insert, the defaults, a conversation's own, a drop", async () => {
		await s.store.insert(
			{ agentThing: A1, session: S1, model: model("p1"), location: at("m1"), standIn: "" },
			context,
		);
		assert.deepEqual(await naming(["m1", "p1"]), ["a s1 location m1", "a s1 model p1"]);
		await s.store.setModel({ agentThing: A1, model: model("p2") }, context);
		await s.store.moveLocation({ agentThing: A1, location: at("m2") }, context);
		assert.deepEqual(await naming(["m1", "p1"]), [], "A's defaults no longer name what they named before");
		assert.deepEqual(
			await naming(["m2", "p2"]),
			["a s1 location m2", "a s1 model p2"],
			"A's defaults name the machine and the provider they were set to",
		);
		// A conversation's own choices (a subagent's: the main one's move would move the defaults too): a compaction set
		// later keeps the names its location and model stored.
		const sub = ids.conversation("2");
		await s.store.addAgent({ agentThing: A1, agent: { conversation: sub, name: "reviewer" } }, context);
		await s.store.moveLocation({ agentThing: A1, conversation: sub, location: at("m1") }, context);
		await s.store.setModel({ agentThing: A1, conversation: sub, model: model("p1") }, context);
		await s.store.setCompaction({ agentThing: A1, conversation: sub, compaction: null }, context);
		assert.deepEqual(
			await naming(["m1", "p1"]),
			["c s1 location m1", "c s1 model p1"],
			"a conversation's own choices name their machine and provider",
		);
		// A dropped move and a cleared model name nothing.
		await s.store.moveLocation({ agentThing: A1, conversation: sub, location: null }, context);
		await s.store.setModel({ agentThing: A1, conversation: sub, model: null }, context);
		await s.store.setModel({ agentThing: A1, model: null }, context);
		assert.deepEqual(await naming(["m1", "p1", "p2"]), []);
		assert.deepEqual(await naming(["m2"]), ["a s1 location m2"]);
	});

	it("are gone with A's rows and with an ended conversation", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		s.current.set(session, "w1");
		const conversations = [conversation(ROOT_CONVERSATION), conversation(ids.conversation("2"))];
		assert.equal(await report(session, "w1", whole(1, { conversations })), "applied");
		await s.store.moveLocation(
			{ agentThing: agent, conversation: ids.conversation("2"), location: at("m1") },
			context,
		);
		assert.deepEqual(await naming(["m1"]), [`c ${session} location m1`]);
		assert.equal(await report(session, "w1", changes(2, { ended: [ids.conversation("2")] })), "applied");
		assert.deepEqual(await naming(["m1"]), []);
		await s.store.moveLocation({ agentThing: agent, location: at("m1") }, context);
		await s.store.remove({ agentThing: agent }, context);
		assert.deepEqual(await naming(["m1"]), []);
	});

	it("are read by session too: A's rows of sessions, their conversations' choices by agent", async () => {
		await s.store.insert(
			{ agentThing: A1, session: S1, model: model("p1"), location: at("m1"), standIn: "" },
			context,
		);
		await s.store.insert(
			{ agentThing: A2, session: S2, model: model("p1"), location: at("m2"), standIn: "" },
			context,
		);
		await s.store.moveLocation({ agentThing: A1, conversation: ROOT_CONVERSATION, location: at("m1") }, context);
		const workspaces = [S1, S2, ids.workspace("elsewhere")];
		const rows = await s.store.agentChoices.ofWorkspaces.page({ workspaces }, 10, context);
		assert.deepEqual(
			rows.items.map(
				({ session, agentThing, machine, provider }) => `${session} ${agentThing} ${machine} ${provider}`,
			),
			["s1 a1 m1 p1", "s2 a2 m2 p1"],
		);
		const own = await s.store.settingChoices.ofAgentThings.page({ agentThings: [A1, A2] }, 10, context);
		assert.deepEqual(
			own.items.map(({ agentThing, machine, provider }) => `${agentThing} ${machine} ${provider}`),
			["a1 m1 "],
		);
	});
});

// Astra, round 1: a definition this item reads (the defaults' `location`, A's `location`) changed in place would refuse
// a deployed store; the frozen copies below are the stored version 1 the deploy keeps.
describe("a store written before home was the default", () => {
	/** Version 1 of a location as stored: a machine and a full path, or none. */
	const LocationV1 = union([
		obj({ machine: str({ min: 1, max: 200 }), folder: str({ min: 1, max: 4096, pattern: "^/" }) }),
		nul(),
	]);
	/** Version 1 of the session defaults' table, its `defaults` frozen as stored (`null`: then a folder of its own). */
	const DefaultsV1 = sessionsPlugin.table("defaults", {
		version: 1,
		columns: {
			sessionDefaults: str(),
			defaults: json(
				obj({
					model: union([ModelChoice, nul()]),
					location: LocationV1,
					shared: bool(),
					opensWith: union([ViewId, nul()]),
				}),
				{ version: 1 },
			),
			machine: str(),
			provider: str(),
		},
		key: ["sessionDefaults"],
		indexes: { by_machine: ["machine", "sessionDefaults"], by_provider: ["provider", "sessionDefaults"] },
	});
	/** Version 1 of A's table, its `location` frozen as stored (a session's own folder was a plain location). */
	const AgentsV1 = sessionsPlugin.table("agents", {
		version: 1,
		columns: {
			agentThing: str(),
			session: str(),
			createdAt: int(),
			model: json(union([ModelChoice, nul()]), { version: 1 }),
			location: json(LocationV1, { version: 1 }),
			machine: str(),
			provider: str(),
			incarnation: str(),
			seq: int(),
			run: json(RunStateSchema, { version: 1 }),
			busy: int(),
			pending: int(),
			lastMessageAt: int(),
			answeredAt: int(),
			wakeAt: int(),
		},
		key: ["agentThing"],
		indexes: {
			by_session: ["session", "agentThing"],
			pending: ["pending", "agentThing"],
			by_machine: ["machine", "session", "agentThing"],
			by_provider: ["provider", "session", "agentThing"],
		},
	});
	/** The old writers, at the stores' own object names, so the tables are the same ones. */
	const OldDefaults = sessionsPlugin.local("defaults-store", {
		version: 1,
		params: {},
		members: { put: method(obj({ sessionDefaults: str() })) },
	});
	const OldAgents = sessionsPlugin.local("store", {
		version: 2,
		params: {},
		members: { put: method(obj({ agentThing: str(), session: str(), folder: str() })) },
	});
	const old = defineFacet((host) => {
		host.serve(OldDefaults, (_params, self) => {
			const rows = self.table(DefaultsV1);
			return {
				put: ({ sessionDefaults }, ctx) =>
					self.tx(async (tx) => {
						const defaults = { model: null, location: null, shared: false, opensWith: null };
						tx.put(rows, { sessionDefaults, defaults, machine: "", provider: "" });
						return null;
					}, ctx),
			};
		});
		host.serve(OldAgents, (_params, self) => {
			const rows = self.table(AgentsV1);
			const choices = self.table(SettingsV1);
			const reported = self.table(ConversationsV1);
			return {
				put: ({ agentThing, session, folder }, ctx) =>
					self.tx(async (tx) => {
						// A subagent's choice and its reported row, as version 1 of each table stored them.
						const sub = ids.conversation("7");
						tx.put(choices, {
							agentThing: ids.thing(agentThing, AgentKind),
							conversation: sub,
							session: ids.session(session),
							model: { kind: "unset" },
							location: { kind: "unset" },
							compaction: { kind: "set", value: null },
							machine: ids.thing("", MachineV1),
							provider: ids.thing("", ModelProviderV2),
						});
						tx.put(reported, {
							agentThing: ids.thing(agentThing, AgentKind),
							conversation: sub,
							name: "helper",
							model: null,
							location: null,
							run: { kind: "idle" },
							lastActivityAt: ids.epochMs(3),
						});
						tx.put(rows, {
							agentThing,
							session,
							createdAt: 1,
							model: null,
							location: { machine: "m1", folder },
							machine: "m1",
							provider: "",
							incarnation: "",
							seq: 0,
							run: { kind: "idle" },
							busy: 0,
							pending: 0,
							lastMessageAt: 0,
							answeredAt: 0,
							wakeAt: 0,
						});
						return null;
					}, ctx),
			};
		});
	});

	it("opens with today's code: the defaults' null and A's own folder read as they were written", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-old-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		const folder = "/home/ann/p4-work/pi/s-old";
		await on(path, [{ name: SESSIONS, facet: old }], async (host) => {
			await (await host.get(OldDefaults, {}, context)).put({ sessionDefaults: "d-old" }, context);
			await (await host.get(OldAgents, {}, context)).put({ agentThing: "a-old", session: "s-old", folder }, context);
		});
		await on(path, [THINGS, RUNTIME_BASE, { name: SESSIONS, facet: sessionsFacet }], async (host) => {
			const defaults = await host.get(DefaultsStore, {}, context);
			const read = await defaults.defaults.ofSessionDefaults.page(
				{ sessionDefaults: ids.thing("d-old", SessionDefaultsKind) },
				1,
				context,
			);
			assert.deepEqual(read.items, [{ model: null, location: null, shared: false, opensWith: null }]);
			const agents = await host.get(AgentStore, {}, context);
			const row = (await agents.agents.one.page({ agentThing: ids.thing("a-old", AgentKind) }, 1, context)).items[0];
			assert.deepEqual(row?.location, { machine: "m1", folder }, "an old session keeps its own folder");
			assert.equal(row?.main, ROOT_CONVERSATION, "an old session's main conversation is its root");
			const agentThing = ids.thing("a-old", AgentKind);
			assert.deepEqual(
				(await agents.settings.ofAgentThing.page({ agentThing }, 10, context)).items,
				[{ conversation: ids.conversation("7"), compaction: null }],
				"an old choice has no tools of its own and is not archived",
			);
			assert.deepEqual(
				(await agents.conversations.ofAgentThing.page({ agentThing }, 10, context)).items.map((c) => c.name),
				["helper"],
				"an old conversation is listed, not archived",
			);
		});
	});
});

describe("a store written at agents version 2 (with stand-in names, before the main conversation)", () => {
	/** The old writer, at the store's own object name, so the table is the same one. */
	const OldAgents = sessionsPlugin.local("store", {
		version: 4,
		params: {},
		members: { put: method(obj({ agentThing: str(), session: str() })) },
	});
	const old = defineFacet((host) => {
		host.serve(OldAgents, (_params, self) => {
			const rows = self.table(AgentsV2);
			return {
				put: ({ agentThing, session }, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, {
							agentThing: ids.thing(agentThing, AgentKind),
							session: ids.session(session),
							createdAt: ids.epochMs(1),
							model: null,
							location: null,
							machine: ids.thing("", MachineV1),
							provider: ids.thing("", ModelProviderV2),
							incarnation: "",
							seq: 0,
							run: { kind: "idle" },
							busy: 0,
							pending: 0,
							lastMessageAt: ids.epochMs(0),
							answeredAt: ids.epochMs(0),
							wakeAt: ids.epochMs(0),
							standIn: "Session",
						});
						return null;
					}, ctx),
			};
		});
	});

	it("opens with today's code: each row's main conversation is its root, its stand-in kept", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-v2-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		await on(path, [{ name: SESSIONS, facet: old }], async (host) => {
			await (await host.get(OldAgents, {}, context)).put({ agentThing: "a-v2", session: "s-v2" }, context);
		});
		await on(path, [THINGS, RUNTIME_BASE, { name: SESSIONS, facet: sessionsFacet }], async (host) => {
			const agents = await host.get(AgentStore, {}, context);
			const row = (await agents.agents.one.page({ agentThing: ids.thing("a-v2", AgentKind) }, 1, context)).items[0];
			assert.deepEqual(
				[row?.main, row?.standIn],
				[ROOT_CONVERSATION, "Session"],
				"a version 2 row's main conversation is its root",
			);
		});
	});
});

describe("a store written before Windows folders (location columns at version 1, POSIX only)", () => {
	/** The old writers, at the stores' own object names, so the tables are the same ones. */
	const OldDefaults = sessionsPlugin.local("defaults-store", {
		version: 1,
		params: {},
		members: { put: method(obj({ sessionDefaults: str(), folder: str() })) },
	});
	const OldAgents = sessionsPlugin.local("store", {
		version: 5,
		params: {},
		members: { put: method(obj({ agentThing: str(), session: str(), folder: str() })) },
	});
	const old = defineFacet((host) => {
		host.serve(OldDefaults, (_params, self) => {
			const rows = self.table(DefaultsRowsV1);
			return {
				put: ({ sessionDefaults, folder }, ctx) =>
					self.tx(async (tx) => {
						const location = { machine: ids.thing("m1", MachineV1), folder: ids.folder(folder) };
						const defaults = { model: null, location, shared: true, opensWith: null };
						tx.put(rows, {
							sessionDefaults: ids.thing(sessionDefaults, SessionDefaultsKind),
							defaults,
							machine: location.machine,
							provider: ids.thing("", ModelProviderV2),
						});
						return null;
					}, ctx),
			};
		});
		host.serve(OldAgents, (_params, self) => {
			const rows = self.table(AgentsV3);
			const choices = self.table(SettingsV2);
			const reported = self.table(ConversationsV2);
			return {
				put: ({ agentThing, session, folder }, ctx) =>
					self.tx(async (tx) => {
						const thing = ids.thing(agentThing, AgentKind);
						const location = { machine: ids.thing("m1", MachineV1), folder: ids.folder(folder) };
						const sub = ids.conversation("7");
						tx.put(choices, {
							agentThing: thing,
							conversation: sub,
							session: ids.session(session),
							model: { kind: "unset" },
							location: { kind: "set", value: location },
							compaction: { kind: "unset" },
							machine: location.machine,
							provider: ids.thing("", ModelProviderV2),
							name: "",
						});
						tx.put(reported, {
							agentThing: thing,
							conversation: sub,
							name: "helper",
							model: null,
							location,
							run: { kind: "idle" },
							lastActivityAt: ids.epochMs(3),
							archived: 0,
						});
						tx.put(rows, {
							agentThing: thing,
							session: ids.session(session),
							createdAt: ids.epochMs(1),
							model: null,
							location,
							machine: location.machine,
							provider: ids.thing("", ModelProviderV2),
							incarnation: "",
							seq: 0,
							run: { kind: "idle" },
							busy: 0,
							pending: 0,
							lastMessageAt: ids.epochMs(0),
							answeredAt: ids.epochMs(0),
							wakeAt: ids.epochMs(0),
							standIn: "",
							main: ROOT_CONVERSATION,
						});
						return null;
					}, ctx),
			};
		});
	});

	it("opens with today's code: the old POSIX folders read as written, a Windows folder is stored beside them", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-paths-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		const folder = "/home/ann/webshop";
		await on(path, [{ name: SESSIONS, facet: old }], async (host) => {
			await (await host.get(OldDefaults, {}, context)).put({ sessionDefaults: "d-old", folder }, context);
			await (await host.get(OldAgents, {}, context)).put({ agentThing: "a-old", session: "s-old", folder }, context);
		});
		await on(path, [THINGS, RUNTIME_BASE, { name: SESSIONS, facet: sessionsFacet }], async (host) => {
			const location = { machine: ids.thing("m1", MachineV1), folder: ids.folder(folder) };
			const sessionDefaults = ids.thing("d-old", SessionDefaultsKind);
			const defaults = await host.get(DefaultsStore, {}, context);
			const read = await defaults.defaults.ofSessionDefaults.page({ sessionDefaults }, 1, context);
			assert.deepEqual(
				read.items[0]?.location,
				{ kind: "folder", location },
				"the defaults' old folder reads as written, a folder choice",
			);
			const agentThing = ids.thing("a-old", AgentKind);
			const agents = await host.get(AgentStore, {}, context);
			const row = (await agents.agents.one.page({ agentThing }, 1, context)).items[0];
			assert.deepEqual(row?.location, location, "A's old folder reads as written");
			const settings = (await agents.settings.ofAgentThing.page({ agentThing }, 10, context)).items;
			assert.deepEqual(settings[0]?.location, location, "a conversation's old choice reads as written");
			const reportedRows = (await agents.conversations.ofAgentThing.page({ agentThing }, 10, context)).items;
			assert.deepEqual(reportedRows[0]?.location, location, "a reported conversation's old folder reads as written");

			const windows = { machine: ids.thing("m1", MachineV1), folder: ids.folder("C:\\Users\\ann\\webshop") };
			await agents.moveLocation({ agentThing, location: windows }, context);
			await agents.moveLocation({ agentThing, conversation: ids.conversation("7"), location: windows }, context);
			const changed = await defaults.setFields(
				{ sessionDefaults, fields: { location: { kind: "folder", location: windows } } },
				context,
			);
			assert.deepEqual(changed.location, { kind: "folder", location: windows });
			const moved = (await agents.agents.one.page({ agentThing }, 1, context)).items[0];
			assert.deepEqual(moved?.location, windows, "A's Windows folder is stored and read back");
			const chosen = (await agents.settings.ofAgentThing.page({ agentThing }, 10, context)).items;
			assert.deepEqual(chosen[0]?.location, windows, "a conversation's Windows folder is stored and read back");
		});
	});
});

// Conversations version 4 (the subagents list): `subagent` from each row's own name, `forked` 0 for every older row.
describe("a store written before scratch folders (the defaults' cells at version 2)", () => {
	/** The old writer, at the store's own object name, so the table is the same one. */
	const OldDefaults = sessionsPlugin.local("defaults-store", {
		version: 2,
		params: {},
		members: { put: method(obj({ sessionDefaults: str(), folder: opt(str()) })) },
	});
	const old = defineFacet((host) => {
		host.serve(OldDefaults, (_params, self) => {
			const rows = self.table(DefaultsRowsV2);
			return {
				put: ({ sessionDefaults, folder }, ctx) =>
					self.tx(async (tx) => {
						const location =
							folder === undefined ? null : { machine: ids.thing("m1", MachineV1), folder: ids.folder(folder) };
						tx.put(rows, {
							sessionDefaults: ids.thing(sessionDefaults, SessionDefaultsKind),
							defaults: { model: null, location, shared: true, opensWith: null },
							machine: location?.machine ?? ids.thing("", MachineV1),
							provider: ids.thing("", ModelProviderV2),
						});
						return null;
					}, ctx),
			};
		});
	});

	it("opens with today's code: a folder reads as a folder choice, `null` stays (now a scratch folder on This device)", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-scratch-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		const folder = "/home/ann/webshop";
		await on(path, [{ name: SESSIONS, facet: old }], async (host) => {
			const writer = await host.get(OldDefaults, {}, context);
			await writer.put({ sessionDefaults: "d-folder", folder }, context);
			await writer.put({ sessionDefaults: "d-null" }, context);
		});
		await on(path, [THINGS, RUNTIME_BASE, { name: SESSIONS, facet: sessionsFacet }], async (host) => {
			const defaults = await host.get(DefaultsStore, {}, context);
			const read = async (id: string) =>
				(
					await defaults.defaults.ofSessionDefaults.page(
						{ sessionDefaults: ids.thing(id, SessionDefaultsKind) },
						1,
						context,
					)
				).items[0]?.location;
			const location = { machine: ids.thing("m1", MachineV1), folder: ids.folder(folder) };
			assert.deepEqual(await read("d-folder"), { kind: "folder", location }, "a folder choice");
			assert.equal(await read("d-null"), null, "null stays null");
			const machine = ids.thing("m2", MachineV1);
			const sessionDefaults = ids.thing("d-null", SessionDefaultsKind);
			await defaults.setFields({ sessionDefaults, fields: { location: { kind: "scratch", machine } } }, context);
			assert.deepEqual(await read("d-null"), { kind: "scratch", machine }, "a scratch choice stored beside them");
			const named = await defaults.names.byMachine.page({ things: [machine] }, 10, context);
			assert.deepEqual(
				named.items.map((row) => row.sessionDefaults),
				[sessionDefaults],
				"a scratch choice names its machine",
			);
		});
	});
});

describe("a store written before the subagents list (conversations at version 3)", () => {
	const OldAgents = sessionsPlugin.local("store", {
		version: 6,
		params: {},
		members: { put: method(obj({ agentThing: str(), session: str() })) },
	});
	/** The rows: main, a registered subagent (forked), an archived one, a former main, a row no registry names. */
	const old = defineFacet((host) => {
		host.serve(OldAgents, (_params, self) => {
			const rows = self.table(AgentsV4);
			const choices = self.table(Settings);
			const reported = self.table(ConversationsV3);
			return {
				put: ({ agentThing, session }, ctx) =>
					self.tx(async (tx) => {
						const thing = ids.thing(agentThing, AgentKind);
						const conversation = (key: string, name: string, at: number, archived = 0) =>
							tx.put(reported, {
								agentThing: thing,
								conversation: ids.conversation(key),
								name,
								model: null,
								location: null,
								run: { kind: "idle" },
								lastActivityAt: ids.epochMs(at),
								archived,
							});
						const registered = (key: string, name: string, forkedAt?: number) =>
							tx.put(choices, {
								agentThing: thing,
								conversation: ids.conversation(key),
								session: ids.session(session),
								model: { kind: "unset" },
								location: { kind: "unset" },
								compaction: { kind: "unset" },
								machine: NO_MACHINE_ID,
								provider: ids.thing("", ModelProviderV2),
								name,
								...(forkedAt === undefined ? {} : { forkedAt: forkedAt as EntryId }),
							});
						conversation("10", "main", 1);
						conversation("7", "helper", 4);
						registered("7", "helper", 3);
						conversation("8", "tests", 2, 1);
						registered("8", "tests");
						// The session's main before a switch: its row keeps the main conversation's name.
						conversation(ROOT_CONVERSATION, "main", 3);
						// Reported while the subagents plugin kept the registry itself: no registry row names it.
						conversation("9", "legacy", 5);
						// An odd row: an empty name (no writer makes one; the step reads the name alone).
						conversation("11", "", 6);
						tx.put(rows, {
							agentThing: thing,
							session: ids.session(session),
							createdAt: ids.epochMs(1),
							model: null,
							location: null,
							machine: NO_MACHINE_ID,
							provider: ids.thing("", ModelProviderV2),
							incarnation: "w1",
							seq: 1,
							run: { kind: "idle" },
							busy: 0,
							pending: 0,
							lastMessageAt: ids.epochMs(0),
							answeredAt: ids.epochMs(0),
							wakeAt: ids.epochMs(0),
							standIn: "",
							main: ids.conversation("10"),
						});
						return null;
					}, ctx),
			};
		});
	});

	/** Writes the old rows into a store at `path` (made there). */
	const written = (path: string) =>
		on(path, [{ name: SESSIONS, facet: old }], async (host) => {
			await (await host.get(OldAgents, {}, context)).put({ agentThing: "a-old", session: "s-old" }, context);
		});

	/** Opens the store at `path` with the sessions plugin: it lists them as the data step says, the registry kept. */
	const migrated = (path: string) =>
		on(path, [THINGS, WORKER_W1, { name: SESSIONS, facet: sessionsFacet }], async (host) => {
			const agentThing = ids.thing("a-old", AgentKind);
			const agents = await host.get(AgentStore, {}, context);
			const listed = async (archived: boolean) =>
				(await agents.subagents.of.page({ agentThing, archived }, 10, context)).items.map(
					({ conversation, name, forked }) => [conversation, name, forked],
				);
			assert.deepEqual(
				await listed(false),
				[
					["11", "", false],
					["9", "legacy", false],
					["7", "helper", false],
				],
				"the registered subagent (no ⑂ for an older row) and the stale rows, never main or a former main",
			);
			assert.deepEqual(await listed(true), [["8", "tests", false]], "the archived subagent");
			const fork = await agents.settings.one.page({ agentThing, conversation: ids.conversation("7") }, 1, context);
			assert.equal(fork.items[0]?.forkedAt, 3, "the registry keeps the fork");
			// The worker's next whole report (its first is whole) removes the row no registry names, as before.
			const report: Report = {
				kind: "whole",
				seq: 2,
				run: { kind: "idle" },
				busy: 0,
				conversations: [],
				lastMessageAt: ids.epochMs(0),
				answeredAt: ids.epochMs(0),
				wakeAt: null,
				active: false,
			};
			assert.equal(
				(await agents.report({ session: ids.session("s-old"), incarnation: "w1", report }, context)).kind,
				"applied",
			);
			assert.deepEqual(await listed(false), [["7", "helper", false]], "the stale rows are gone");
		});

	it("lists the registered subagents, a stale unregistered row until a whole report removes it; none forked", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-subagents-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		await written(path);
		await migrated(path);
	});

	// A backup taken before the change restores the old rows: the restored store's first open migrates them alike.
	it("migrates a store restored from a backup taken before", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-subagents-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		await written(path);
		const env = new NodeExecutionEnv({ cwd: dir });
		const folder = join(dir, "backup");
		await mkdir(folder, { mode: 0o700 });
		const remote = new FileSystemSyncRemote(env, folder);
		const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
		try {
			await remote.putBatch("server-old", 0, store.lastSeq, "old", encodeSnapshot(store.export(context)), context, {
				archive: true,
			});
		} finally {
			await store.close(context);
		}
		await restoreServerStore(join(dir, "restored"), remote, env, "server-old", context);
		await migrated(join(dir, "restored", "server", "store.sqlite"));
	});
});

describe("a store written before `active` (agents at version 4)", () => {
	const OldAgents = sessionsPlugin.local("store", {
		version: 7,
		params: {},
		members: { put: method(obj({ agentThing: str(), session: str() })) },
	});
	/** A row at work in the foreground, so pending: its worker's last report applied (`w1`, seq 1). */
	const old = defineFacet((host) => {
		host.serve(OldAgents, (_params, self) => {
			const rows = self.table(AgentsV4);
			return {
				put: ({ agentThing, session }, ctx) =>
					self.tx(async (tx) => {
						tx.put(rows, {
							agentThing: ids.thing(agentThing, AgentKind),
							session: ids.session(session),
							createdAt: ids.epochMs(1),
							model: null,
							location: null,
							machine: NO_MACHINE_ID,
							provider: ids.thing("", ModelProviderV2),
							incarnation: "w1",
							seq: 1,
							run: { kind: "busy" },
							busy: 1,
							pending: 1,
							lastMessageAt: ids.epochMs(0),
							answeredAt: ids.epochMs(0),
							wakeAt: ids.epochMs(0),
							standIn: "",
							main: ROOT_CONVERSATION,
						});
						return null;
					}, ctx),
			};
		});
	});

	it("opens with today's code: an old row has no task that can run, its pending kept until a report", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sessions-active-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const path = join(dir, "store.sqlite");
		await on(path, [{ name: SESSIONS, facet: old }], async (host) => {
			await (await host.get(OldAgents, {}, context)).put({ agentThing: "a-old", session: "s-old" }, context);
		});
		await on(path, [THINGS, WORKER_W1, { name: SESSIONS, facet: sessionsFacet }], async (host) => {
			const agents = await host.get(AgentStore, {}, context);
			const pending = async () =>
				(await agents.agents.pending.page({}, 10, context)).items.map(({ agentThing }) => agentThing);
			assert.deepEqual(await pending(), ["a-old"], "the row's pending as version 4 wrote it");
			// The run ended; the report leaves `active` out, so the row keeps its migrated 0.
			const report: Report = { kind: "changes", seq: 2, run: { kind: "idle" }, busy: 0 };
			assert.equal(
				(await agents.report({ session: ids.session("s-old"), incarnation: "w1", report }, context)).kind,
				"applied",
			);
			assert.deepEqual(await pending(), [], "active is 0: nothing keeps it pending");
		});
	});
});

/** The base's runtime with worker `w1` current for every session: its reports are applied. */
const WORKER_W1 = storeBase(() => "w1");

/** No machine named (a location column's `machine` for none). */
const NO_MACHINE_ID = "" as MachineId;

/** The base's runtime as the sessions plugin reads it here: no runner, so the start pass waits. */
const RUNTIME_BASE = storeBase(() => undefined);

/** A host on the store file at `path` with `facets` loaded, for `work`; closed after it. */
async function on(
	path: string,
	facets: readonly PluginFacet<PiRoamPrincipal>[],
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load(facets, context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
