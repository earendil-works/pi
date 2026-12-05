// The sessions plugin's stored choices in a move's report (`references.ts`; target §8, "Moving a workspace"; ERNDL-1343
// test 12): through the things store's `moveReport`, the live sessions' locations (their defaults and their
// conversations' own) and the session defaults linked in the moved subtree, each naming a machine that stops coming,
// counted there only (a session or a defaults outside it naming the same machine left out), an archived session's left
// out; and the two reads, by the thing and by what the subtree holds, answering alike whichever is taken.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, MAIN_CONVERSATION, type MessageData } from "@earendil-works/p4/v1";
import type { SubtreeSessions } from "@earendil-works/p4/v1/server";
import { TestBox } from "../../environments/test/test-machine.ts";
import { BY } from "../../things/test/kind-server.ts";
import { type SessionDefaults, SessionDefaultsKind } from "../contract.ts";
import { DefaultsStore } from "../defaults.ts";
import { defaultsChoices, sessionChoices } from "../references.ts";
import { type SessionsServer, sessionsServer, WITH_MACHINES } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context, WITH_MACHINES);
});

afterEach(() => s.close());

/** Defaults whose location is on `machine`. */
const on = (machine: string): SessionDefaults => ({
	model: null,
	location: { machine, folder: "/d" },
	shared: true,
	opensWith: null,
});

/** A plain workspace `name` below `parent`. */
const plain = (name: string, parent: string) =>
	s.n.things.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);

/** Session `name` below `parent`, its defaults' location moved to `machine` (written as the store, unchecked). */
async function workingOn(name: string, parent: string, machine: string): Promise<{ session: string; agent: string }> {
	const session = await s.session(name, { location: null, model: null }, parent);
	const agent = await s.agentOf(session);
	await s.store.moveLocation({ agent, location: { machine, folder: "/w" } }, context);
	return { session, agent };
}

/** `choices` as `what thing count` lines, sorted. */
const lines = (choices: readonly { thing: string; what: MessageData; count: number }[]) =>
	choices.map(({ thing, what, count }) => `${what.key} ${thing} ${count}`).sort();

describe("a move's report", () => {
	it("counts the choices naming a lost machine in the moved subtree only, an archived session's left out", async () => {
		const [a, b] = [await plain("A", s.n.pi), await plain("B", s.n.pi)];
		const box = await s.n.things.make({ kind: TestBox.name, workspace: a, name: "Box", input: {}, by: BY }, context);
		const moved = await plain("W", a);
		const first = await workingOn("S1", moved, box);
		await s.store.moveLocation(
			{ agent: first.agent, conversation: MAIN_CONVERSATION, location: { machine: box, folder: "/main" } },
			context,
		);
		const second = await workingOn("S2", moved, box);
		const defaults = { kind: SessionDefaultsKind.name, name: "Defaults", by: BY };
		await s.n.things.make({ ...defaults, workspace: moved, input: { defaults: on(box) } }, context);
		// Outside the moved subtree: neither counted.
		await workingOn("S3", a, box);
		await s.n.things.make({ ...defaults, workspace: a, input: { defaults: on(box) } }, context);
		const report = () => s.n.things.moveReport({ parent: a, workspace: moved, to: b }, context);
		const before = await report();
		assert.deepEqual(lines(before.choices), [`choiceDefaults ${box} 1`, `choiceLocation ${box} 3`]);
		assert.deepEqual(before.choices[0]?.what.namespace, "sessions");
		assert.equal(before.archivedLeftOut, false);
		await s.n.things.setArchived({ parent: moved, workspace: second.session, archived: true }, context);
		const after = await report();
		assert.deepEqual(lines(after.choices), [`choiceDefaults ${box} 1`, `choiceLocation ${box} 2`]);
		assert.equal(after.archivedLeftOut, true);
	});
});

describe("the two reads", () => {
	/** The subtree holding `workspaces` and the defaults things `defaults`. */
	const subtree = (workspaces: readonly string[], defaults: readonly string[]): SubtreeSessions => ({
		workspaces: new Set(workspaces),
		things: new Set(defaults),
		thingsOfKind: new Map([[SessionDefaultsKind.name, defaults]]),
	});
	/** Ids of workspaces holding no session, which only weigh a subtree. */
	const padding = Array.from({ length: 1000 }, (_, i) => `empty-${i}`);
	const at = (machine: string) => ({ kind: "at" as const, location: { machine, folder: "/w" } });
	const model = (provider: string) => ({ provider, model: "m", thinking: "off" as const });

	it("answer alike by the thing (few choices name it) and by what the subtree holds (many do)", async () => {
		await s.store.insert({ agent: "a1", session: "s1", model: model("p1"), location: at("m1") }, context);
		await s.store.insert({ agent: "a2", session: "s2", model: model("p2"), location: at("m1") }, context);
		await s.store.insert({ agent: "a3", session: "outside", model: model("p1"), location: at("m1") }, context);
		await s.store.moveLocation(
			{ agent: "a2", conversation: MAIN_CONVERSATION, location: { machine: "m1", folder: "/x" } },
			context,
		);
		const store = await s.n.host.get(DefaultsStore, {}, context);
		await store.set({ thing: "d1", defaults: { ...on("m1"), model: model("p1") } }, context);
		await store.set({ thing: "d-outside", defaults: on("m1") }, context);
		const things = ["m1", "p1"];
		const read = (workspaces: readonly string[]) =>
			s.n.host.root(async (ctx) => {
				const under = subtree(workspaces, ["d1"]);
				const sessions = await sessionChoices(things, under, ctx);
				const defaults = await defaultsChoices(things, under, ctx);
				return [
					...sessions.map(({ thing, what, count }) => `${what.key} ${thing} ${count}`),
					...defaults.map(({ thing, what, count }) => `${what.key} ${thing} ${count}`),
				].sort();
			}, context);
		const expected = ["choiceDefaults m1 1", "choiceDefaults p1 1", "choiceLocation m1 3", "choiceModel p1 1"];
		// Three workspaces: more rows name the things, so what the subtree holds is read by key.
		assert.deepEqual(await read(["w", "s1", "s2"]), expected, "read by key (more name the things): the same counts");
		// More workspaces than choices: the choices are read by the thing and kept where the subtree holds them.
		assert.deepEqual(await read(["w", "s1", "s2", ...padding]), expected);
	});
});
