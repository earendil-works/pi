// The machine part in the real harness (`harnessWorld`: a worker's host with the things and harness plugins' worker
// facets, a fixture holding, a faux model): a session holding This device with Work, its main conversation working in a
// folder there, runs `bash` there and gets its output, and the prompt says where tools run; Work withheld (This device
// has no other agents' tick, so the holding drops it: no tick, not held), the next `bash` has no environment (an error
// result) and the prompt says no machine is available; the environments plugin reloaded while the session holds This
// device, the next `bash` still runs there, and under `P4_LOCAL_PI_ENV=1` an environment of the worker's daemon
// connection from before the reload is refused (the reload closed it).
// The holding's held things are the fixture's (ERNDL-1250 brings the holding of real references).

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, obj, plugin, until } from "@earendil-works/p4/v1";
import { ids, within } from "@earendil-works/p4/v1/testing";
import {
	createCodingTools,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	piEnvDaemons,
	ROOT_CONVERSATION_ID,
	type SubmissionId,
} from "@earendil-works/p4/v1/worker";
import type { OpenHarness } from "@earendil-works/p4/v1/worker/harness";
import { type HeldThing, interfaceSlot } from "@earendil-works/p4/v1/worker/harness";
import {
	FAUX,
	type HarnessWorld,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { eventually } from "../../../test/until.ts";
import { MachineV1, ThisDevice } from "../contract.ts";
import { MachineEnvs } from "../contract.worker.ts";
import environmentsWorker from "../worker.ts";

const testNames = plugin("test");

/** This device's thing in the fixture. */
const DEVICE = ids.thing("this-device-1", ThisDevice);

/** A kind giving the coding tools' `bash`, direct, to whoever holds it (the coding tools kind comes with its item). */
const Tools = testNames.thing("tools", { version: 1, ticks: {}, input: obj({}) });

/** This device as the holding gives it, held with Work. */
const DEVICE_HELD = {
	thing: DEVICE,
	workspace: ids.workspace("w1"),
	depth: 1,
	kind: ThisDevice.name,
	implements: MachineV1.name,
	// The fixture's reference: live with Work (the part checks both at the call), named.
	ref: { name: { value: "This device" }, state: { value: { kind: "live" } }, granted: new Set(["work"]) },
	granted: new Set(["work"]),
} as unknown as HeldThing;

/** The machine part's slot: where the sessions plugin's holding lists the machines for this plugin's part. */
const MACHINES_SLOT = interfaceSlot(MachineV1.name, "pi.environments");

/** A holding of the fixture's model provider, the tools, and This device while `held` (also at the machine part's slot). */
const holding = (held: boolean) =>
	holdingOf({
		[ModelProviderKind.name]: [PROVIDER],
		[Tools.name]: [],
		[ThisDevice.name]: held ? [DEVICE_HELD] : [],
		[MACHINES_SLOT]: held ? [DEVICE_HELD] : [],
	});

let world: HarnessWorld | undefined;
let folder: string | undefined;

afterEach(async () => {
	await world?.close(context);
	world = undefined;
	if (folder !== undefined) await rm(folder, { recursive: true, force: true });
	folder = undefined;
});

/** The settled status of submission `id`. */
async function settled(harness: OpenHarness, id: SubmissionId) {
	return (await (await harness.durable.submission(id, context))!.wait(context)).status;
}

/**
 * Submits one turn whose model calls `bash` with `command`, then answers: its tool result, and the system text the
 * model saw at the turn's first request (the machine section in effect, as the system messages replay it).
 */
async function bashTurn(harness: OpenHarness, command: string, requestId: string) {
	let system = "";
	FAUX.setResponses([
		(context) => {
			// The sections in effect: each system message replaces sections by name, `null` removes one.
			const shown = new Map<string, string>();
			for (const message of context.messages) {
				if (message.role !== "system") continue;
				for (const [key, value] of Object.entries(message.sections ?? {})) {
					if (value === null) shown.delete(key);
					else shown.set(key, value);
				}
			}
			system = shown.get("machine") ?? "";
			return fauxAssistantMessage([fauxToolCall("bash", { command })], { stopReason: "toolUse" });
		},
		fauxAssistantMessage([fauxText("ok")]),
	]);
	const id = await harness.submit(undefined, { text: "run", requestId, author: SENDER }, context);
	assert.equal(await settled(harness, id), "done");
	const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
	const result = (await root.context(context)).messages.filter((message) => message.role === "toolResult").at(-1);
	assert.ok(result?.role === "toolResult");
	const text = result.content.map((part) => (part.type === "text" ? part.text : "")).join("");
	return { result, text, system };
}

describe("the machine part in the harness", () => {
	it("runs bash in the conversation's folder on This device held with Work, and stops when Work is withheld", async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "p4-env-e2e-")));
		const bash = createCodingTools().tools!.find(({ name }) => name === "bash")!;
		world = await harnessWorld(context, {
			holding: holding(true),
			settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(folder) } },
			facets: [
				{ name: "pi.environments", facet: environmentsWorker },
				partFacet("test.tools", Tools, () => ({ tools: [{ ...bash, direct: true }] })),
			],
		});
		const harness = await world.harness(context);
		const ran = await bashTurn(harness, "pwd", "r-pwd");
		assert.ok(!ran.result.isError, ran.text);
		assert.ok(ran.text.includes(folder), ran.text);
		assert.ok(ran.system.includes(`Tools run on This device, in ${folder}.`), ran.system);
		world.hold(holding(false));
		const refused = await bashTurn(harness, "pwd", "r-withheld");
		assert.ok(refused.result.isError, refused.text);
		assert.ok(refused.system.includes("No machine is available here: commands cannot run."), refused.system);
		assert.deepEqual(world.errors, []);
	});

	it("keeps working across a reload of the environments plugin while the session holds This device", async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "p4-env-e2e-")));
		const bash = createCodingTools().tools!.find(({ name }) => name === "bash")!;
		world = await harnessWorld(context, {
			holding: holding(true),
			settings: { ...SETTINGS, location: { machine: DEVICE, folder: ids.folder(folder) } },
			facets: [
				{ name: "pi.environments", facet: environmentsWorker },
				partFacet("test.tools", Tools, () => ({ tools: [{ ...bash, direct: true }] })),
			],
		});
		const harness = await world.harness(context);
		assert.ok((await bashTurn(harness, "pwd", "r-before")).text.includes(folder));
		await world.reload("pi.environments", context);
		const after = await bashTurn(harness, "pwd", "r-after");
		assert.ok(!after.result.isError && after.text.includes(folder), after.text);
		assert.deepEqual(world.errors, []);
	});

	it("refuses the worker's old daemon connection after a reload of the environments plugin", async () => {
		assert.ok(piEnvDaemons().local !== undefined, "no pi-env daemon: run `npm run build:daemon` in packages/env");
		const flag = process.env.P4_LOCAL_PI_ENV;
		process.env.P4_LOCAL_PI_ENV = "1";
		try {
			world = await harnessWorld(context, {
				holding: holding(true),
				facets: [{ name: "pi.environments", facet: environmentsWorker }],
			});
		} finally {
			if (flag === undefined) delete process.env.P4_LOCAL_PI_ENV;
			else process.env.P4_LOCAL_PI_ENV = flag;
		}
		const envs = await world.host.registry(MachineEnvs, context);
		const byKind = await until(
			envs,
			(entries) => entries.has(ThisDevice.name),
			within("This device's entry", context),
		);
		const env = await byKind
			.get(ThisDevice.name)!
			.env(DEVICE, ids.workspace("w1"), { machine: DEVICE, folder: ids.folder("/tmp") }, context);
		assert.ok((await env.exec("true", {}, context)).ok, "the connection works before the reload");
		await world.reload("pi.environments", context);
		await eventually(
			() =>
				env.exec("true", {}, context).then(
					(result) => result.ok,
					() => false,
				),
			(ran) => !ran,
		);
	});
});
