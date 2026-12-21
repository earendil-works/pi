// `admitBySessionAccess` (`src/api/v1/worker/admit-by-session-access.ts`): a worker object admitted from its caller's
// answer on the session's agent thing (a stand-in server serves `SessionAccess` as the test sets it): a person granted
// exactly the answer's ticks the object declares, denied on `null`, following the answer live; the session's own worker
// and the server granted every declared tick; another session's worker denied.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	createHost,
	defineFacet,
	type Host,
	memoryLinkPair,
	method,
	obj,
	type PiRoamPrincipal,
	plugin,
	type RefState,
	Server,
	Session,
	until,
	type Writable,
} from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, type AgentThingId } from "@earendil-works/pi-roam/v1/sessions";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { admitBySessionAccess, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";

const testNames = plugin("test");

/** A worker object with Read (its look), Send (its send, including Read) and Stop. */
const Chat = testNames.remote("chat", {
	version: 1,
	params: {},
	hostAddress: () => Session({ session: ids.session("s1") }),
	admission: obj({}),
	methods: { doLook: method(), doSend: method(), doStop: method() },
	ticks: { read: { gives: ["doLook"] }, send: { gives: ["doSend", "read"] }, stop: { gives: ["doStop"] } },
});

const ANN: PiRoamPrincipal = { kind: "person", person: ids.person("ann"), name: "Ann" };

const hosts: Host<PiRoamPrincipal>[] = [];

afterEach(async () => {
	for (const host of hosts.splice(0).reverse()) await host.close(context);
});

/** Ann's answer on the agent thing, as the stand-in server's `SessionAccess` gives it (anyone else gets none). */
type Answer = { agentThing: AgentThingId; ticks: string[] } | null;
const Answers = testNames.registry<Answer, Answer>("answers", { version: 1 });

/** A stand-in server serving `SessionAccess` with Ann's answer as `answer` sets it, and worker `s1` linked to it. */
async function setUp() {
	let answer: Writable<Answer> | undefined;
	const server = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		onError: (error) => assert.fail(error.kind),
	});
	await server.load(
		[
			{
				name: "test.agent",
				facet: defineFacet((host) => {
					host.serve(Answers, { compose: (table) => table[0]?.value ?? null });
					contribute(host, "test.answer", (self) => {
						answer = self.writable<Answer>(null);
						self.contribute(Answers, answer);
					});
					host.serve(SessionAccess, ({ callerKey: caller }, _principal, self) => ({
						answer: self.derive([self.registry(Answers)], ([given]) =>
							caller === callerKey(ANN) ? given : null,
						),
					}));
				}),
			},
		],
		context,
	);
	const worker = createHost<PiRoamPrincipal>({
		address: Session({ session: ids.session("s1") }),
		principal: { kind: "worker", session: ids.session("s1") },
		principalKey: callerKey,
		onError: (error) => assert.fail(error.kind),
	});
	const [up, down] = memoryLinkPair();
	worker.connect(up, { principal: { kind: "server" }, trusted: true }, context);
	server.accept(down, { principal: { kind: "worker", session: ids.session("s1") }, trusted: true }, context);
	await worker.load(
		[
			{
				name: "pi.worker",
				facet: defineFacet((host) =>
					host.serve(WorkerRuntime, { compose: () => ({ session: "s1" }) as unknown as WorkerRuntime }),
				),
			},
			{
				name: "test.chat",
				facet: defineFacet((host) =>
					host.serve(
						Chat,
						() => ({ doLook: async () => null, doSend: async () => null, doStop: async () => null }),
						{
							admit: admitBySessionAccess(Chat),
						},
					),
				),
			},
		],
		context,
	);
	hosts.push(server, worker);
	return { worker, answer: answer! };
}

describe("admitBySessionAccess", () => {
	it("grants a person exactly the answer's declared ticks, denies on null, and follows the answer live", async () => {
		const { worker, answer } = await setUp();
		await worker.root(
			async (ctx) => {
				const chat = await ctx.get(Chat, {}, { readyTimeout: 100 }).catch(() => undefined);
				assert.equal(chat, undefined, "denied while the answer is null");
			},
			context,
			{ principal: ANN },
		);
		answer.set({ agentThing: ids.thing("a1", AgentKind), ticks: ["read", "send", "configure"] });
		await worker.root(
			async (ctx) => {
				const chat = await ctx.get(Chat, {});
				assert.deepEqual([...chat.granted].sort(), ["doLook", "doSend", "read", "send"]);
				answer.set(null);
				await until(
					chat.state,
					(state: RefState) => state.kind === "failed" && state.cause.kind === "denied",
					within("the denial", ctx),
				);
			},
			context,
			{ principal: ANN },
		);
	});

	it("grants the session's own worker and the server every declared tick, denies another session's worker", async () => {
		const { worker } = await setUp();
		for (const principal of [{ kind: "worker", session: ids.session("s1") }, { kind: "server" }] as const) {
			await worker.root(
				async (ctx) =>
					assert.deepEqual([...(await ctx.get(Chat, {})).granted].sort(), [
						"doLook",
						"doSend",
						"doStop",
						"read",
						"send",
						"stop",
					]),
				context,
				{ principal },
			);
		}
		await assert.rejects(
			worker.root(async (ctx) => ctx.get(Chat, {}, { readyTimeout: 100 }), context, {
				principal: { kind: "worker", session: ids.session("s2") },
			}),
		);
	});
});
