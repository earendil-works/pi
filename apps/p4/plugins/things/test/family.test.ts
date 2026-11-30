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
	method,
	obj,
	type Reference,
	str,
	ticksOf,
} from "@earendil-works/p4/v1";
import type { Things } from "../contract.server.ts";
import {
	defineThingFamily,
	FamilyMemberRegistries,
	familyMemberParts,
	familyMembers,
	familyMembersIn,
} from "../family.ts";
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
	it("is a kind of many family members; a member is data, its helpers the family's entries per host", () => {
		assert.deepEqual(
			[Machine.name, Machine.info.family, Machine.contract.name],
			["test.machine", "many", "test.machine"],
		);
		assert.deepEqual(
			[ThisDevice.family, ThisDevice.name, ThisDevice.data.version],
			["test.machine", "test.this-device", 1],
		);
		const entry = ThisDevice.server({ run: (config, command) => `${config.folder}: ${command}` });
		assert.deepEqual(
			[entry.family, entry.familyMember, entry.data],
			["test.machine", "test.this-device", ThisDevice.data],
		);
		assert.equal(entry.part.run({ folder: "/home" }, "ls"), "/home: ls");
		assert.deepEqual(ThisDevice.worker({ shell: "bash" }).part, { shell: "bash" });
		assert.throws(
			() => Machine.familyMember("test/bad", { version: 1, makers: "plugin", config: obj({}), input: obj({}) }),
			/may hold no "\/" or "@"/,
		);
	});
});

describe("the shared family-member registries", () => {
	it("take one facet's members of two families through one contribution per registry; each view reads its own", async () => {
		const ssh = defineFacet((_host, self) => {
			familyMembers(self, Machine.familyMembers.server, [ThisDevice.server({ run: () => "" })]);
			familyMembers(self, Login.familyMembers.server, [Ssh.server({})]);
		});
		w = await world(context, [{ name: "test-ssh", facet: ssh }]);
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		assert.deepEqual([...familyMembersIn(table, Machine.familyMembers.server).keys()], ["test.this-device"]);
		assert.deepEqual([...familyMembersIn(table, Login.familyMembers.server).keys()], ["test.ssh-key"]);
		assert.equal(familyMembersIn(table, Login.familyMembers.server).get("test.ssh-key")?.plugin, "test-ssh");
		assert.deepEqual(w.errors, []);
	});

	it("report a member name taken twice; the first by plugin name keeps it", async () => {
		const first = defineFacet((_host, self) =>
			familyMembers(self, Machine.familyMembers.server, [ThisDevice.server({ run: () => "a" })]),
		);
		const second = defineFacet((_host, self) =>
			familyMembers(self, Machine.familyMembers.server, [ThisDevice.server({ run: () => "b" })]),
		);
		w = await world(context, [
			{ name: "test-b", facet: second },
			{ name: "test-a", facet: first },
		]);
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		const kept = familyMembersIn(table, Machine.familyMembers.server).get("test.this-device");
		assert.equal(kept?.plugin, "test-a");
		assert.ok(JSON.stringify(w.errors).includes("contributed twice"), JSON.stringify(w.errors));
	});

	it("file an entry under its own family, whichever family's view a JavaScript caller hands it to", async () => {
		const facet = defineFacet((_host, self) =>
			// Past the types: the views are over one shared registry, each entry carries its family.
			familyMembers(self, Machine.familyMembers.server, [Ssh.server({}) as never]),
		);
		w = await world(context, [{ name: "test-wrong", facet }]);
		const table = (await w.host.registry(FamilyMemberRegistries.server, context)).value;
		assert.equal(familyMembersIn(table, Machine.familyMembers.server).get(Ssh.name), undefined);
		assert.equal(table.get(Ssh.family)?.get(Ssh.name)?.plugin, "test-wrong");
	});
});

describe("a family's next version and its members' types (Astra r2)", () => {
	it("keeps its views and declares its members through an unrelated evolution", () => {
		const Next = Machine.evolve((e) => e.renameTick("use", "ride"));
		assert.deepEqual(Next.familyMembers, Machine.familyMembers);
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

	it("contributes members of one family with different inputs in one array (Astra r3; type tests)", () => {
		// Type tests only: never called.
		const typed = (self: Parameters<typeof familyMembers>[0]) => {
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
			familyMembers(self, Machine.familyMembers.server, [
				Bike.server({ run, making: async ({ input }) => void input.wheel }),
				Boat.server({ run, making: async ({ input }) => void input.hull }),
			]);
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
			familyMembers(self, WorkspaceKind.familyMembers.server, [
				Desk.server({ making: async ({ input, parent }) => void (input.title + parent) }),
				Room.server({ making: async ({ input }) => void input.size }),
			]);
		};
		// Never called: the types are the test.
		void typed;
	});

	it("types a member's input in its own `making` and a make of the evolved family (type tests)", () => {
		// Type tests only: never called.
		const typed = (things: Reference<typeof Things>) => {
			const Bike = Machine.familyMember("test.bike", {
				version: 1,
				makers: "plugin",
				config: obj({}),
				input: obj({ title: str() }),
			});
			Bike.server({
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
			Project.server({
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
