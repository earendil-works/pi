// Families (`family.ts`, target §7; D38, D46 (E), D243): `defineThingFamily` declares a kind as `defineThing` does, of
// sort `many`; `Family.familyMember(name, data)` declares a member (data only), whose helpers make the family's entries
// per host; the three shared registries hold every family's members by family and name: one facet contributes members
// of two families through the collector (`familyMembers`), once per registry; a member name taken twice is reported and
// the first by plugin name keeps it; a family's view reads only its own members; an entry of another family handed to
// a view is filed under its own family; a family's next version (`evolve`) is the same family (its members' declarer
// and views kept, Astra r2), `WorkspaceKind` evolves too; a member's `making` gets its declared input typed (Astra r2).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FacetSelf,
	method,
	obj,
	type Reference,
	str,
	ticksOf,
} from "@earendil-works/p4/v1";
import type { Things } from "../contract.server.ts";
import { defineThingFamily, FamilyMemberRegistries, familyMemberParts, familyMembersIn } from "../family.ts";
import { thingFamilyMemberHarness } from "../thing-harness.ts";
import { thingFamilyMemberPage } from "../thing-page.ts";
import { thingFamilyMemberServer } from "../thing-server.ts";
import { makeThing } from "../things-object.ts";
import { WorkspaceKind } from "../workspace.ts";
import { type World, world } from "./world.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** What a machine family member supplies on each host (types only). */
type MachineParts = {
	readonly server: { readonly run: (command: string) => string };
	readonly worker: { readonly shell: string };
	readonly page: { readonly title: string };
};

const Machine = defineThingFamily("test.machine", {
	version: 1,
	methods: { doUse: method() },
	ticks: { use: { label: label("use"), gives: ["doUse"] } },
	familyMembers: familyMemberParts<MachineParts>(),
});

const Login = defineThingFamily("test.login", {
	version: 1,
	ticks: { use: { label: label("use"), for: "agents" } },
	familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
});

const ThisDevice = Machine.familyMember("test.this-device", {
	version: 1,
	makers: "plugin",
	config: obj({ folder: str() }),
	input: obj({}),
});

const Ssh = Login.familyMember("test.ssh-key", {
	version: 1,
	makers: "people",
	config: obj({}),
	input: obj({ host: str() }),
});

let w: World | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

describe("a family", () => {
	it("is a kind of many family members; a member is data, declared with a checked name", () => {
		assert.deepEqual(
			[Machine.name, Machine.info.family, Machine.contract.name],
			["test.machine", "many", "test.machine"],
		);
		assert.deepEqual(
			[ThisDevice.family, ThisDevice.name, ThisDevice.data.version],
			["test.machine", "test.this-device", 1],
		);
		assert.throws(
			() => Machine.familyMember("test/bad", { version: 1, makers: "plugin", config: obj({}), input: obj({}) }),
			/may hold no "\/" or "@"/,
		);
	});
});

describe("the shared family-member registries", () => {
	it("take one facet's members of two families through one contribution per registry; each family reads its own", async () => {
		const ssh = defineFacet((_host, self) => {
			thingFamilyMemberServer(self, ThisDevice, { run: (config, command) => `${config.folder}: ${command}` });
			thingFamilyMemberServer(self, Ssh, {});
		});
		w = await world(context, [{ name: "test-ssh", facet: ssh }]);
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		assert.deepEqual([...familyMembersIn(table, Machine).keys()], ["test.this-device"]);
		assert.deepEqual([...familyMembersIn(table, Login).keys()], ["test.ssh-key"]);
		const entry = familyMembersIn(table, Machine).get("test.this-device")!;
		assert.deepEqual(
			[entry.plugin, entry.value.family, entry.value.familyMember, entry.value.data],
			["test-ssh", "test.machine", "test.this-device", ThisDevice.data],
		);
		const part = entry.value.part as { run: (config: { folder: string }, command: string) => string };
		assert.equal(part.run({ folder: "/home" }, "ls"), "/home: ls");
		assert.deepEqual(w.errors, []);
	});

	it("report a member name taken twice; the first by plugin name keeps it", async () => {
		const first = defineFacet((_host, self) => thingFamilyMemberServer(self, ThisDevice, { run: () => "a" }));
		const second = defineFacet((_host, self) => thingFamilyMemberServer(self, ThisDevice, { run: () => "b" }));
		w = await world(context, [
			{ name: "test-b", facet: second },
			{ name: "test-a", facet: first },
		]);
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		const kept = familyMembersIn(table, Machine).get("test.this-device");
		assert.equal(kept?.plugin, "test-a");
		assert.ok(JSON.stringify(w.errors).includes("contributed twice"), JSON.stringify(w.errors));
	});
});

describe("a family's next version and its members' types (Astra r2)", () => {
	it("declares its members through an unrelated evolution", () => {
		const Next = Machine.evolve((e) => e.renameTick("use", "ride"));
		assert.deepEqual(
			ticksOf(Next.contract).map(({ name }) => name),
			["ride"],
		);
		const member = Next.familyMember("test.next-device", {
			version: 1,
			makers: "plugin",
			config: obj({}),
			input: obj({}),
		});
		assert.deepEqual([member.family, member.name], [Machine.name, "test.next-device"]);
	});

	it("checks an evolved workspace family's members against its next ticks: added, renamed, removed (Opus, Astra r3)", () => {
		const data = { version: 1, leaf: false, makers: "plugin", input: obj({}) } as const;
		const Scheduled = WorkspaceKind.evolve((e) => e.addTick("schedule", { label: label("schedule") }));
		assert.equal(
			Scheduled.familyMember("test.planned", { ...data, defaultGrants: { everyone: ["schedule"] } }).name,
			"test.planned",
		);
		const Renamed = WorkspaceKind.evolve((e) => e.renameTick("managePeople", "roster"));
		Renamed.familyMember("test.team", { ...data, defaultGrants: { everyone: ["roster"] } });
		assert.throws(
			// @ts-expect-error the old spelling after a rename
			() => Renamed.familyMember("test.team", { ...data, defaultGrants: { everyone: ["managePeople"] } }),
			/"managePeople" is no tick for everyone/,
		);
		const NoTicks = WorkspaceKind.evolve((e) => e.removeTick("manageTicks"));
		assert.throws(
			// @ts-expect-error a removed tick
			() => NoTicks.familyMember("test.lean", { ...data, defaultGrants: { everyone: ["manageTicks"] } }),
			/"manageTicks" is no tick for everyone/,
		);
	});

	it("contributes members of one family with different inputs, one call each (Astra r3; type tests)", () => {
		// Type tests only: never called.
		const typed = (self: FacetSelf) => {
			const Bike = Machine.familyMember("test.bike2", {
				version: 1,
				makers: "plugin",
				config: obj({}),
				input: obj({ wheel: str() }),
			});
			const Boat = Machine.familyMember("test.boat", {
				version: 1,
				makers: "plugin",
				config: obj({}),
				input: obj({ hull: str() }),
			});
			const run = (_config: unknown, command: string) => command;
			thingFamilyMemberServer(self, Bike, { run, making: async ({ input }) => void input.wheel });
			thingFamilyMemberServer(self, Boat, { run, making: async ({ input }) => void input.hull });
			const Desk = WorkspaceKind.familyMember("test.desk", {
				version: 1,
				makers: "plugin",
				leaf: false,
				input: obj({ title: str() }),
			});
			const Room = WorkspaceKind.familyMember("test.room", {
				version: 1,
				makers: "plugin",
				leaf: true,
				input: obj({ size: str() }),
			});
			thingFamilyMemberServer(self, Desk, { making: async ({ input, parent }) => void (input.title + parent) });
			thingFamilyMemberServer(self, Room, { making: async ({ input }) => void input.size });
			// A worker part and a page part, typed by the family's parts (the page's `Make` by the member's input).
			thingFamilyMemberHarness(self, Bike, { shell: "bash" });
			thingFamilyMemberPage(self, Bike, { title: "Bike" });
			// @ts-expect-error a server part lacking the family's function
			thingFamilyMemberServer(self, Bike, {});
		};
		// Never called: the types are the test.
		void typed;
	});

	it("types a member's input in its own `making` and a make of the evolved family (type tests)", () => {
		// Type tests only: never called.
		const typed = (things: Reference<typeof Things>, self: FacetSelf) => {
			const Bike = Machine.familyMember("test.bike", {
				version: 1,
				makers: "plugin",
				config: obj({}),
				input: obj({ title: str() }),
			});
			thingFamilyMemberServer(self, Bike, {
				run: (_config, command) => command,
				making: async ({ input }) => {
					const title: string = input.title;
					// @ts-expect-error a field the member's input lacks
					void input.nope;
					void title;
				},
			});
			const Project = WorkspaceKind.familyMember("test.project", {
				version: 1,
				makers: "plugin",
				leaf: false,
				input: obj({ title: str() }),
			});
			thingFamilyMemberServer(self, Project, {
				making: async ({ input, parent }) => {
					const both: string = input.title + parent;
					// @ts-expect-error a field the member's input lacks
					void input.nope;
					void both;
				},
			});
			const Next = Machine.evolve((e) => e.renameTick("use", "ride"));
			const by = { kind: "plugin", plugin: "test" } as const;
			makeThing(
				things,
				Next,
				{ familyMember: Bike, workspace: "pi", name: "B", by, input: { title: "b" } },
				context,
			);
			makeThing(
				things,
				Next,
				// @ts-expect-error a member of another family
				{ familyMember: Ssh, workspace: "pi", name: "S", by, input: { host: "h" } },
				context,
			);
		};
		// Never called: the types are the test.
		void typed;
	});
});
