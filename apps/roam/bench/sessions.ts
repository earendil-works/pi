// The sessions plugin's numbers (ERNDL-1250; target §9, performance.md): on the sessions server's
// test host (the things plugin and the sessions plugin's server facet, no recorder), Pi > a team of 50,000 sessions at
// the team of 50 (300 in a quick run), each made through the session workspace kind with its agent thing, 30 persons
// present in the team. Measured:
// - the agent thing held by the 30 persons in each of 50 sessions (10 quick): the first values cold (every hold at
//   once, after a reload), and the heap per held agent thing, settled;
// - a choice (`setModel`) reaching the last of 100 holders of one agent thing;
// - `SessionAccess`: an answer cold (after a reload), and the heap per (session, caller) held;
// - reports through the fence with their facts (`OwnAgent.report`: A's commit, then the World's: a session busy and
//   idle in turn), per second;
// - the facts' start pass over every session, nothing stale and with 1 % stale (reports committed, their facts not
//   published), and the heap it takes;
// - the start pass over 2,000 working sessions (300 quick) when a runner appears: to its last start, and
//   `Things.archivedOf` over them cold (after a reload of the things plugin) and warm.
// Run from apps/roam with Node 26, on an otherwise idle machine:
//   node --conditions=source --disable-warning=ExperimentalWarning bench/sessions.ts

import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { ModelProviderV2 } from "@earendil-works/pi-roam/v1/providers";
import { callerKey, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { FactsPublisher, healFacts } from "../plugins/sessions/facts.ts";
import { OwnAgent, type Report } from "../plugins/sessions/own.ts";
import { SESSIONS as PLUGIN, sessionsServer } from "../plugins/sessions/test/sessions.ts";
import { eventually } from "../test/until.ts";
import { benchResults } from "./support/result.ts";

const results = benchResults("sessions");
const ROUNDS = results.runs(10, 5);
const TEAM = results.runs(50_000, 300);
const HELD = results.runs(50, 10);
const READERS = 30;
const WORKING = results.runs(2_000, 300);
const REPORTS = results.runs(1_000, 100);

setFlagsFromString("--expose-gc");
const gc = runInNewContext("gc") as () => void;

/** The heap in bytes once settled: full collections, a turn of the event loop after each. */
async function heap(): Promise<number> {
	for (let i = 0; i < 6; i++) {
		gc();
		await new Promise((resolve) => setImmediate(resolve));
	}
	return process.memoryUsage().heapUsed;
}

/** A whole report (`seq` 1), or the changes of `seq`: `busy` conversations at work. */
const report = (seq: number, busy: number): Report =>
	seq === 1
		? {
				kind: "whole",
				seq,
				run: { kind: "idle" },
				busy: 0,
				conversations: [],
				lastMessageAt: ids.epochMs(0),
				answeredAt: ids.epochMs(0),
				wakeAt: null,
				active: false,
			}
		: { kind: "changes", seq, busy, run: busy > 0 ? { kind: "busy" } : { kind: "idle" } };

const s = await sessionsServer(context, [], "none");
const team = await s.n.workspace(ids.session("team"));
const persons: PiRoamPrincipal[] = [];
for (let i = 0; i < READERS; i++) persons.push(await s.n.person(`p${i}`, team));
const sessions: SessionId[] = [];
for (let i = 0; i < TEAM; i++) sessions.push(await s.session(`s${String(i).padStart(5, "0")}`, {}, team));
const held = sessions.slice(0, HELD);
const agents = await Promise.all(held.map((session) => s.agentOf(session)));
console.log(`sessions: seeded ${sessions.length} sessions`);

// The agent thing held by every reader in each of the held sessions: cold first values, settled heap per hold.
const colds: number[] = [];
const perHold: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	await s.n.world.reload(PLUGIN, context);
	const before = await heap();
	const started = performance.now();
	const holders = await Promise.all(held.map((session, i) => s.n.holders(persons, session, agents[i]!)));
	colds.push(performance.now() - started);
	perHold.push(((await heap()) - before) / (HELD * READERS));
	for (const holder of holders) await holder.release();
}
results.time("the agent thing held by every reader of each session: the first values, cold", colds);
results.size("the agent thing: the heap per held agent thing, settled", perHold);

// A choice reaching the last of 100 holders.
const reached: number[] = [];
{
	const hundred = await s.n.holders(
		Array.from({ length: 100 }, (_, i) => persons[i % READERS]!),
		held[0]!,
		agents[0]!,
	);
	for (let round = 0; round < ROUNDS; round++) {
		const model = {
			provider: ids.thing("p1", ModelProviderV2),
			model: ids.model(`m${round}`),
			thinking: "off",
		} as const;
		const started = performance.now();
		await s.store.setModel({ agentThing: agents[0]!, model }, context);
		await Promise.all(
			hundred.held.map(({ ref, ctx }) => until(ref.model, (value) => value?.model === model.model, ctx)),
		);
		reached.push(performance.now() - started);
	}
	await hundred.release();
}
results.time("a choice reaching the last of 100 holders of the agent thing", reached);

// `SessionAccess`: an answer cold, the heap per (session, caller).
const answers: number[] = [];
const perAnswer: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	await s.n.world.reload(PLUGIN, context);
	await s.n.host.root(async (ctx) => {
		const before = await heap();
		const started = performance.now();
		let count = 0;
		for (const session of held) {
			for (const person of persons) {
				await ctx.get(SessionAccess, { session, callerKey: callerKey(person) });
				count++;
			}
		}
		answers.push((performance.now() - started) / count);
		perAnswer.push(((await heap()) - before) / count);
	}, context);
}
results.time("SessionAccess: an answer, cold", answers);
results.size("SessionAccess: the heap per session and caller", perAnswer);

// Reports through the fence with their facts.
const perSecond: number[] = [];
{
	const session = held[0]!;
	s.current.set(session, s.n.host.incarnation);
	await s.n.host.root(
		async (ctx) => {
			const own = await ctx.get(OwnAgent, { session });
			let seq = 0;
			await own.report(report(++seq, 0), ctx);
			for (let round = 0; round < ROUNDS; round++) {
				const started = performance.now();
				for (let i = 0; i < REPORTS; i++) {
					seq++;
					await own.report(report(seq, seq % 2), ctx);
				}
				perSecond.push(REPORTS / ((performance.now() - started) / 1000));
			}
		},
		context,
		{ principal: { kind: "worker", session } },
	);
}
results.opsPerSecond("reports through the fence with their facts", perSecond);

// The facts' start pass over every session: nothing stale, then 1 % stale.
const things = await s.n.host.get(Things, {}, context);
const facts = await s.n.host.get(FactsPublisher, {}, context);
const publish = async (session: SessionId) => void (await facts.publish({ session }, context));
await healFacts(s.store, things, publish, context);
const clean: number[] = [];
const passHeap: number[] = [];
const stale: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	const before = await heap();
	let started = performance.now();
	await healFacts(s.store, things, publish, context);
	clean.push(performance.now() - started);
	passHeap.push((await heap()) - before);
	// 1 % of the sessions: a busy report committed (the store alone), its facts not published.
	for (let i = round % 100; i < sessions.length; i += 100) {
		const session = sessions[i]!;
		s.current.set(session, "bench");
		await s.store.report(
			{ session, incarnation: "bench", report: { ...report(1, 0), seq: round + 1, busy: round % 2 } as Report },
			context,
		);
	}
	started = performance.now();
	await healFacts(s.store, things, publish, context);
	stale.push(performance.now() - started);
}
results.time("the facts' start pass over every session, nothing stale", clean);
results.memory("the facts' start pass: the heap it takes", passHeap);
results.time("the facts' start pass over every session, 1 % stale", stale);

// The start pass over the working sessions, and its archived check.
const working = sessions.slice(0, WORKING);
for (const session of working) {
	s.current.set(session, "bench-working");
	await s.store.report({ session, incarnation: "bench-working", report: { ...report(1, 0), busy: 1 } }, context);
}
const passes: number[] = [];
const archivedCold: number[] = [];
const archivedWarm: number[] = [];
for (let round = 0; round < ROUNDS; round++) {
	s.starts.length = 0;
	const started = performance.now();
	await s.newRunner();
	await eventually(
		() => s.starts.length,
		(count) => count >= working.length,
	);
	passes.push(performance.now() - started);
	await s.n.world.reload("pi.things", context);
	let checked = performance.now();
	await things.archivedOf({ workspaces: working }, context);
	archivedCold.push(performance.now() - checked);
	checked = performance.now();
	await things.archivedOf({ workspaces: working }, context);
	archivedWarm.push(performance.now() - checked);
}
results.time("the start pass over the working sessions, to its last start", passes);
results.time("the start pass's archived check over the working sessions, cold", archivedCold);
results.time("the start pass's archived check over the working sessions, warm", archivedWarm);

await s.close();
await results.write();
