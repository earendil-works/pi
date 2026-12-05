// The machine rule (`contract.server.ts`, target §14): Use is asked of a person, Work of an agent, nothing of the
// server; a person let in only by a kind's own tick (an SSH host's Edit) may not use the machine, nor an agent let in
// otherwise; the server always may; a refusal says why in the message the person or agent reads.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Caller } from "@earendil-works/p4/v1";
import { checkMachine, machineAvailable, machineTick } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { refused } from "../../things/test/kind-server.ts";

const LEO: Caller = { kind: "person", person: ids.person("leo") };
const AGENT: Caller = { kind: "agent", session: ids.session("s1") };
const SERVER: Caller = { kind: "server" };

/** A machine's id. */
const M1 = ids.thing("m1");

/** Asserts `fn` refuses as `forbidden` with message `key`. */
const refuses = (fn: () => void, key: string) => refused(Promise.resolve().then(fn), "forbidden", key);

describe("the tick the machine rule asks", () => {
	it("is Use of a person, Work of an agent, none of the server", () => {
		assert.deepEqual([machineTick(LEO), machineTick(AGENT), machineTick(SERVER)], ["use", "work", undefined]);
	});
});

describe("whether a caller may use a machine", () => {
	it("a person needs Use: a kind's own tick alone, or no answer, is not enough", () => {
		assert.equal(machineAvailable(LEO, { ticks: ["use"] }), true);
		assert.equal(machineAvailable(LEO, { ticks: ["edit", "use"] }), true);
		assert.equal(machineAvailable(LEO, { ticks: ["edit"] }), false);
		assert.equal(machineAvailable(LEO, undefined), false);
	});

	it("an agent needs Work", () => {
		assert.equal(machineAvailable(AGENT, { ticks: ["work"] }), true);
		assert.equal(machineAvailable(AGENT, { ticks: ["use"] }), false);
		assert.equal(machineAvailable(AGENT, undefined), false);
	});

	it("the server always may", () => {
		assert.equal(machineAvailable(SERVER, undefined), true);
	});
});

describe("refusing a machine", () => {
	it("passes a caller who may, and refuses with why: not here, no Use, no Work", async () => {
		checkMachine(M1, LEO, { ticks: ["use"] });
		checkMachine(M1, SERVER, undefined);
		await refuses(() => checkMachine(M1, LEO, undefined), "notHere");
		await refuses(() => checkMachine(M1, LEO, { ticks: ["edit"] }), "noUse");
		await refuses(() => checkMachine(M1, AGENT, { ticks: ["use"] }), "noWork");
		await refuses(() => checkMachine(M1, AGENT, undefined), "notHere");
	});
});
