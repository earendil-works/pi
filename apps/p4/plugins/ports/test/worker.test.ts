// The agents' port forward tools (`worker.ts`, `agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`) against a real server with the test carrier (`test/plugins/ports-carrier`), the conversation working
// on a box machine in Pi: a script opens a port (recorded as the session's agents', with its conversation), lists the
// machine's forwards and closes the port; an open a worker's restart cuts off runs again on the next worker and the
// port is forwarded once; once an owner takes the agents' Use away they have no tool; without Work on the
// machine (hidden in the session) an open is refused, saying the machine is not available; on a machine whose kind
// carries no forwards an open is refused, saying so.

import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, type KindName, type ThingId, until } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { OneThing } from "@earendil-works/p4/v1/server";
import { ForwardCarriers } from "@earendil-works/p4/v1/server/ports";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { Bare, Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { type Forward, PortsKind } from "../contract.ts";

const PORTS = fileURLToPath(new URL("../", import.meta.url));

const TEST_CARRIER = fileURLToPath(new URL("../../../test/plugins/ports-carrier", import.meta.url));

let t: TestServer;
let things: TestThings;
let h: TestHarness | undefined;

beforeEach(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER, TEST_CARRIER] }, context);
	things = await thingsStore(t.host, context);
});

afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		h = undefined;
		await t?.close(context);
	}
});

/** A machine of `kind` made in Pi, and a harness whose conversation works on it. */
async function workingOn(kind: KindName): Promise<{ harness: TestHarness; machine: MachineId }> {
	// The make made a machine of that kind.
	const machine = (await things.make(
		{ kind, workspace: things.pi, name: kind, input: {}, by: BY },
		context,
	)) as ThingId as MachineId;
	h = await testHarness(
		t,
		{ plugins: [PORTS, TEST_CARRIER], location: { machine, folder: ids.folder("/work") } },
		context,
	);
	return { harness: h, machine };
}

/** The port forwards thing in Pi. */
function portsThing(): Promise<ThingId> {
	return t.host.root(
		async (ctx) =>
			until(
				(await ctx.get(OneThing, { kind: PortsKind.name })).thing,
				(id) => id !== "",
				within("port forwards", ctx),
			),
		context,
	);
}

/** Waits until the agents hold port forwards with Use, so the tools are theirs. */
async function usable(harness: TestHarness): Promise<void> {
	await harness.held(await portsThing(), (held) => held.granted.has("use"), within("port forwards held", context));
}

/** The model's turn running `code` as a script, then its answer. */
function respondWith(harness: TestHarness, code: string): void {
	harness.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
}

/** What the last script returned (parsed), or its error's line as `{ error }`. */
function scriptResult(harness: TestHarness): unknown {
	const { isError, text } = harness
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf("{")));
}

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(harness: TestHarness, code: string): Promise<unknown> {
	respondWith(harness, code);
	assert.equal((await harness.ask("go", context)).status, "done");
	return scriptResult(harness);
}

/** The test carrier. */
async function carrier(): Promise<TestCarrier> {
	// The test carrier plugin contributes its own type.
	return (await t.host.registry(ForwardCarriers, context)).value.get(Box.name)!.value as TestCarrier;
}

describe("the forward tools", () => {
	it("open, list and close a port of the machine the conversation works on", async () => {
		const { harness } = await workingOn(Box.name);
		await usable(harness);
		const result = (await script(
			harness,
			`
			const opened = await tools.pi__ports__forwards__open({ port: 5173, name: "web" });
			const listed = await tools.pi__ports__forwards__list({});
			const closed = await tools.pi__ports__forwards__close({ port: 5173 });
			const after = await tools.pi__ports__forwards__list({});
			return { opened, listed, closed, after };
		`,
		)) as {
			opened: Forward;
			listed: { forwards: Forward[] };
			closed: { closed: Forward | null };
			after: { forwards: Forward[] };
		};
		assert.equal(result.opened.port, 5173);
		assert.equal(result.opened.url, `https://fwd--box--${result.opened.forward}.example`);
		assert.deepEqual(result.opened.opened, {
			kind: "agent",
			session: harness.session,
			conversation: (result.opened.opened as { conversation: string }).conversation,
		});
		assert.deepEqual(result.listed.forwards, [result.opened]);
		assert.deepEqual(result.closed.closed, result.opened);
		assert.deepEqual(result.after.forwards, []);
		assert.deepEqual([harness.errors, t.errors], [[], []]);
	});

	it("forwards a port once when a restart cuts the open off and the next worker runs it again", async () => {
		const { harness, machine } = await workingOn(Box.name);
		await usable(harness);
		const box = await carrier();
		const release = box.holdAnswers();
		respondWith(
			harness,
			`return { opened: (await tools.pi__ports__forwards__open({ port: 8080 })).forward,
				listed: (await tools.pi__ports__forwards__list({})).forwards.map((row) => row.forward) };`,
		);
		const { person, name } = await machineOwner(t, context);
		const id = await (await harness.harness(context)).submit(
			undefined,
			{ text: "go", requestId: randomUUID(), author: { kind: "person", person, name } },
			context,
		);
		// The open reached the server: its forward is there while its answer is held back.
		await eventually(
			() => box.read(machine, context),
			(now) => now.forwards.length === 1,
		);
		await harness.restart(context);
		release();
		const durable = (await harness.harness(context)).durable;
		assert.equal((await (await durable.submission(id, context))!.wait(context)).status, "done");
		assert.deepEqual(scriptResult(harness), { opened: "f1", listed: ["f1"] }, "one forward, the rerun's answer");
	});
});

describe("refusals", () => {
	it("give no tool once the agents' Use is taken away", async () => {
		const { harness } = await workingOn(Box.name);
		await usable(harness);
		// An owner's None for the session's agents on port forwards in Pi: no tick, so nothing held.
		const party = { kind: "agent", session: harness.session } as const;
		await things.setRole(
			{ workspace: things.pi, thing: await portsThing(), party, role: "none", source: BY, by: BY },
			context,
		);
		await eventually(
			async () => {
				const agent = await (await (await harness.harness(context)).durable.root(context)).agent(context);
				return agent.callable.map((tool) => tool.name);
			},
			(names) => !names.some((name) => name.startsWith("pi__ports__forwards__")),
		);
	});

	it("refuse an open without Work on the machine", async () => {
		const { harness, machine } = await workingOn(Box.name);
		await usable(harness);
		await things.setSwitch(
			{ workspace: harness.workspace, item: { kind: "thing", thing: machine }, shown: false },
			context,
		);
		const refused = (await script(harness, `return await tools.pi__ports__forwards__open({ port: 5173 });`)) as {
			error: string;
		};
		assert.match(refused.error, /not available to the caller here/);
		assert.deepEqual((await (await carrier()).read(machine, context)).forwards, [], "nothing forwarded");
	});

	it("refuse an open on a machine whose kind carries no forwards", async () => {
		const { harness } = await workingOn(Bare.name);
		await usable(harness);
		const refused = (await script(harness, `return await tools.pi__ports__forwards__open({ port: 5173 });`)) as {
			error: string;
		};
		assert.match(refused.error, /can't forward ports/);
	});
});
