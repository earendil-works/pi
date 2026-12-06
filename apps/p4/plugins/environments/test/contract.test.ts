// The machines' declarations (`contract.ts`, target §7): the interface `p4.environments.machine` has a
// plain status and two ticks giving no member, Use for people and Work for agents, with Everyone's Use and the Agents'
// Work as default ticks and nothing for a share's guests; This device implements it with no tick and no data of its
// own, made only by its plugin as its one thing in Pi; another plugin's machine kind adds its own tick beside the
// interface's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1, memberNames, ThisDevice, ticksOf } from "@earendil-works/p4/v1";
import { TestBox } from "./test-machine.ts";

/** A contract's ticks: name, label key, audience as the kind records it, what it gives (sorted). */
const ticks = (Kind: typeof ThisDevice | typeof TestBox) =>
	ticksOf(Kind.contract).map(({ name, label, gives }) => [name, label?.key, Kind.info.for[name], [...gives].sort()]);

describe("the machine interface", () => {
	it("declares a plain status, Use for people and Work for agents, neither giving a member", () => {
		assert.equal(MachineV1.name, "p4.environments.machine");
		assert.deepEqual(ticks(ThisDevice), [
			["use", "tickUse", "people", []],
			["work", "tickWork", "agents", []],
		]);
		assert.deepEqual([...memberNames(ThisDevice.contract).state].sort(), ["name", "status"]);
	});

	it("starts a link with Everyone's Use and the Agents' Work, nothing for guests", () => {
		assert.deepEqual(ThisDevice.info.defaultTicks, { everyone: ["use"], agents: ["work"] });
	});
});

describe("This device", () => {
	it("implements the interface with no tick or member of its own", () => {
		assert.equal(ThisDevice.info.interface, MachineV1);
		assert.deepEqual(memberNames(ThisDevice.contract).methods, []);
	});

	it("is made only by its plugin, as its seeded thing in Pi", () => {
		assert.equal(ThisDevice.info.makers, "plugin");
		assert.equal(ThisDevice.info.make, undefined);
		assert.deepEqual(ThisDevice.info.seed, { name: "This device", input: {} });
	});
});

describe("another plugin's machine kind", () => {
	it("has the interface's ticks and default ticks beside its own", () => {
		assert.deepEqual(ticks(TestBox), [
			["edit", "edit", "people", ["label"]],
			["use", "tickUse", "people", []],
			["work", "tickWork", "agents", []],
		]);
		assert.deepEqual(TestBox.info.defaultTicks, { everyone: ["use"], agents: ["work"] });
	});
});
