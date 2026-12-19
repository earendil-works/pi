// The machines' declarations (`contract.ts`, target §7): the interface `pi.environments.machine` has a
// plain status and, from version 2, a plain shell for commands, and two ticks giving no member, Use for people and Work for agents, with Everyone's Use and the Agents'
// Work as default ticks and nothing for a share's guests; This device implements it with no tick and no data of its
// own, made only by its plugin as its one thing in Pi; another plugin's machine kind adds its own tick beside the
// interface's. The machine picker's list and the keeper change their declaration only with their version.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames, ticksOf } from "@earendil-works/p4/v1";
import { TestBox } from "../../../test/test-machine.ts";
import { Machines, MachineV1, MachineV2, ThisDevice } from "../contract.ts";
import { MachineKeeper } from "../own.server.ts";

/** A contract's ticks: name, label key, audience as the kind records it, what it gives (sorted). */
const ticks = (Kind: typeof ThisDevice | typeof TestBox) =>
	ticksOf(Kind.contract).map(({ name, label, gives }) => [name, label?.key, Kind.info.for[name], [...gives].sort()]);

/** Each tick's lowest rung per audience, from a kind's info (`atLeast` in normal form). */
const rungsOf = (
	atLeast: Readonly<
		Record<string, { readonly people: { readonly rung: string }; readonly agents: { readonly rung: string } }>
	>,
) =>
	Object.fromEntries(Object.entries(atLeast).map(([tick, { people, agents }]) => [tick, [people.rung, agents.rung]]));

describe("the machine interface", () => {
	it("declares a plain status and shell, Read and Use for people (Use gives Read) and Work for agents, none giving a member", () => {
		assert.equal(MachineV1.name, "pi.environments.machine");
		assert.deepEqual(ticks(ThisDevice), [
			["read", "tickRead", "people", []],
			["use", "tickUse", "people", ["read"]],
			["work", "tickWork", "agents", []],
		]);
		assert.deepEqual([...memberNames(ThisDevice.contract).state].sort(), ["name", "shell", "status"]);
	});

	it("gives Read to people from Viewer, Use from Participant and Work to agents from Viewer (ERNDL-1534)", () => {
		assert.deepEqual(rungsOf(ThisDevice.info.atLeast), {
			read: ["viewer", "viewer"],
			use: ["participant", "participant"],
			work: ["viewer", "viewer"],
		});
	});
});

describe("This device", () => {
	it("implements the interface with no tick or member of its own", () => {
		assert.equal(ThisDevice.info.interface, MachineV2);
		assert.deepEqual(memberNames(ThisDevice.contract).methods, []);
	});

	it("is made only by its plugin, as its seeded thing in Pi", () => {
		assert.equal(ThisDevice.info.make, undefined);
		assert.deepEqual(ThisDevice.info.seed, { name: "This device", input: {} });
	});
});

describe("another plugin's machine kind", () => {
	it("has the interface's ticks and their rungs beside its own", () => {
		assert.deepEqual(ticks(TestBox), [
			["edit", "edit", "people", ["label"]],
			["read", "tickRead", "people", []],
			["use", "tickUse", "people", ["read"]],
			["work", "tickWork", "agents", []],
		]);
		assert.deepEqual(rungsOf(TestBox.info.atLeast).use, ["participant", "participant"]);
		assert.deepEqual(rungsOf(TestBox.info.atLeast).work, ["viewer", "viewer"]);
	});
});

// The keeper's version 3: a machine's id checked as `MachineId` (1 to 200 characters), where version 2 took any text;
// its version 4: its `home` a placed folder of either system (`FolderPath`), and `place`; its version 5: `scratch`. The
// list's version 4: a list by folded name (a row's `sortName`), where version 3 was a plain array in id order.
describe("the machine picker's list and the keeper", () => {
	it("change their declaration only with their version", () => {
		assert.deepEqual(
			[Machines, MachineKeeper].map(({ name, version, fingerprint }) => [name, version, fingerprint]),
			[
				["pi.environments.machines", 4, "8b5d2d81354f9170"],
				["pi.environments.keeper", 5, "3b802087ea52faba"],
			],
		);
	});
});
