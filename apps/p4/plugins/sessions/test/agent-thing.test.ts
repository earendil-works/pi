// The agent thing (target §9; ERNDL-1250 tests 1, 2, 9): its ticks (Read; Send and Stop including Read; Configure
// giving the choices' writes and no Read) and defaults (Everyone Read and Send, the agents Configure, guests Read; a
// private session's agent thing without Everyone's); reading it (model, location, choices, the agents) starts no
// worker; the agents list is whole and live (a reported subagent appears, an ended one leaves), newest first; the
// choices' writes go through Configure.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, MAIN_CONVERSATION, ticksOf, until } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { type AgentInfo, AgentKind, type Report } from "../contract.ts";
import { SESSIONS, type SessionsServer, sessionsServer } from "./sessions.ts";

let s: SessionsServer;

beforeEach(async () => {
	s = await sessionsServer(context);
});

afterEach(() => s.close());

/** A conversation as a report names it. */
const conversation = (key: string, lastActivity: number): AgentInfo => ({
	conversation: key,
	name: key,
	model: null,
	location: null,
	run: { kind: "idle" },
	lastActivity,
});

describe("the kind", () => {
	it("has Read, Send and Stop including Read, and Configure giving the choices' writes and no Read", () => {
		const ticks = Object.fromEntries(ticksOf(AgentKind.contract).map(({ name, gives }) => [name, [...gives].sort()]));
		assert.deepEqual(ticks, {
			read: [],
			send: ["read"],
			stop: ["read"],
			configure: ["moveLocation", "setCompaction", "setModel"],
		});
		assert.deepEqual(AgentKind.info.defaultTicks, {
			everyone: ["read", "send"],
			agents: ["configure"],
			guests: ["read"],
		});
	});

	it("gives a person present Read and Send, the session's agents Configure; a private session's outsider nothing", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		assert.deepEqual(await s.n.granted(ann, session, agent), ["read", "send"]);
		assert.deepEqual(await s.n.granted({ kind: "worker", session }, session, agent), [
			"configure",
			"moveLocation",
			"setCompaction",
			"setModel",
		]);
		const secret = await s.session("Secret", { shared: false });
		await assert.rejects(s.n.granted(ann, secret, await s.agentOf(secret)));
	});
});

describe("reading it", () => {
	it("gives the model, the location and the choices, live, and starts no worker", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.starts.length = 0;
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			assert.deepEqual([ref.model.value, ref.location.value, ref.settings.value], [null, null, []]);
			const model = { provider: "p1", model: "m1", thinking: "high" } as const;
			await s.store.setModel({ agent, model }, context);
			await until(ref.model, (value) => value?.model === "m1", within("the model", ctx));
		});
		assert.deepEqual(s.starts, []);
	});

	it("lists the agents whole and live, newest first: a reported subagent appears, an ended one leaves", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		s.current.set(session, "w1");
		const report = (value: Report) => s.store.report({ session, incarnation: "w1", report: value }, context);
		await report({
			kind: "whole",
			seq: 1,
			run: { kind: "idle" },
			busy: 0,
			waiting: 0,
			agents: [conversation(MAIN_CONVERSATION, 1)],
			lastMessage: 0,
			answeredAt: 0,
			wakeAt: null,
		});
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			const keys = (value: { rows: readonly AgentInfo[] }) => value.rows.map((row) => row.conversation).join();
			await until(ref.agents, (value) => keys(value) === MAIN_CONVERSATION, within("the main one", ctx));
			await report({ kind: "changes", seq: 2, agents: [conversation("7", 5)] });
			await until(ref.agents, (value) => keys(value) === `7,${MAIN_CONVERSATION}`, within("the subagent", ctx));
			assert.equal(ref.agents.value.moreAfter, false);
			await report({ kind: "changes", seq: 3, ended: ["7"] });
			await until(ref.agents, (value) => keys(value) === MAIN_CONVERSATION, within("its end", ctx));
		});
	});
});

describe("a reload while held", () => {
	it("keeps a holder of the agent thing following it", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		await s.n.holding(ann, session, agent, async (ref, ctx) => {
			await s.n.world.reload(SESSIONS, context);
			const model = { provider: "p1", model: "m3", thinking: "off" } as const;
			await s.store.setModel({ agent, model }, context);
			await until(ref.model, (value) => value?.model === "m3", within("the model after the reload", ctx));
		});
	});
});

describe("choosing", () => {
	it("goes through Configure: the session's agent switches its own model; a person present has no such method", async () => {
		const session = await s.session("Robot");
		const agent = await s.agentOf(session);
		const ann = await s.n.person("Ann");
		const model = { provider: "p1", model: "m2", thinking: "low" } as const;
		await s.n.holding({ kind: "worker", session }, session, agent, async (ref, ctx) => {
			await ref.setModel!({ model }, ctx);
		});
		assert.deepEqual((await s.store.agents.one.page({ agent }, 1, context)).items[0]?.model, model);
		await s.n.holding(ann, session, agent, async (ref) => assert.equal(ref.setModel, undefined));
	});
});
