// The agent's parts across a reload of the sessions plugin's worker facet (moved here from the sessions plugin's worker
// tests: the case watches the harness's own `AgentParts`): with the real holding on a sessions server, the old give
// stays until the successor's pair is given, and nothing is withdrawn in between (Astra 1).

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, type SessionId, until } from "@earendil-works/pi-roam/v1";
import { builtInPlugin, pluginFacet, within } from "@earendil-works/pi-roam/v1/testing";
import { ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { HeldThings, interfaceSlot, thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { type SessionsServer, sessionsServer, withMachines } from "../../../test/sessions-server.ts";
import { DEVICES, Device, Local } from "../../../test/things/devices.ts";
import { eventually } from "../../../test/until.ts";
import { AgentParts } from "../agent-parts.ts";
import { type HarnessWorld, harnessWorld } from "./world.ts";

/** The test's worker facet: the device kind registered and a part over the device interface, giving nothing. */
const parts = defineFacet((_host, self) => {
	thingHarness(self, Local);
	thingHarness(self, Device, () => ({}));
});

let s: SessionsServer;
let w: HarnessWorld | undefined;

beforeEach(async () => {
	s = await sessionsServer(context, [DEVICES, ...(await withMachines(context))]);
});

afterEach(async () => {
	await w?.close(context);
	w = undefined;
	await s.close();
});

/** Whether `worker`'s harness has the extension `name` installed (what the next request gets). */
async function installed(worker: HarnessWorld, name: string): Promise<boolean> {
	const harness = await worker.harness(context);
	const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, context))!;
	return (await root.agent(context)).extensions.some((extension) => extension.name === name);
}

it("never withdraws on a normal reload of the sessions plugin: the old give stays until the successor's pair is given", async (t) => {
	const session: SessionId = await s.session("Robot");
	const sessions = await pluginFacet(builtInPlugin("sessions"), "worker", context);
	w = await harnessWorld(context, {
		standIn: false,
		session,
		server: s.n.host,
		facets: [sessions, { name: "test.parts", facet: parts }],
	});
	s.current.set(session, w.host.incarnation);
	const worker = w;
	const slot = interfaceSlot(Device.name, "test.parts");
	const held = await worker.host.registry(HeldThings, context);
	const first = (await until(held, (v) => (v?.things.get(slot)?.length ?? 0) > 0, within("the holding", context)))!;
	await eventually(
		() => installed(worker, slot),
		(has) => has,
	);
	const withdraw = t.mock.method(AgentParts.prototype, "withdraw");
	await worker.reload(sessions.name, context);
	await until(held, (v) => v !== undefined && v !== null && v.here !== first.here, within("the successor", context));
	assert.equal(withdraw.mock.callCount(), 0, "no withdrawal across the reload");
	assert.equal(await installed(worker, slot), true);
});
