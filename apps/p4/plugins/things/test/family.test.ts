// Families (`family.ts`, target §7; things-decisions 171): `defineThingFamily` declares a kind as `defineThing` does,
// of sort `many`; `Family.familyMember(name, data)` declares a member (data only), whose part on each host its host's
// helper contributes (`thingFamilyMemberServer`, `thingFamilyMemberHarness`, `thingFamilyMemberPage`); the three shared
// registries hold every family's members by family and name: one facet contributes members of two families, once per
// registry; a member name taken twice is reported and the first by plugin name keeps it; each family reads only its own
// members; a family's next version (`evolve`) is the same family, its member declarer made from the next kind
// (`WorkspaceKind` evolves too); a member's `making` gets its declared input typed; a helper called with a union of
// members takes only a part every one of them takes (Astra r4). A member's declaration: its input's `config` field is
// its config schema itself, required; `migrate` only after version 1; a family's server functions answer a promise and
// take a context last (target §7). A worker's or page's registry keeps every plugin's part of a member (the server
// decides which one a host uses), one plugin's second part of a member reported.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FacetSelf,
	type Host,
	type HostError,
	method,
	obj,
	opt,
	type P4Principal,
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
import thingsWorker from "../worker.ts";
import { WorkspaceKind } from "../workspace.ts";
import { type World, world } from "./world.ts";

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** What a machine family member supplies on each host (types only). */
type MachineParts = {
	readonly server: { readonly run: (command: string, context: Context) => Promise<string> };
	readonly worker: { readonly shell: string };
	readonly page: { readonly title: string };
};

/** Two families whose members supply different worker and page parts (an SSH host and an SSH key). */
type HostParts = {
	readonly server: object;
	readonly worker: { readonly env: () => string };
	readonly page: { readonly title: string };
};
type KeyParts = {
	readonly server: object;
	readonly worker: { readonly requestCode: () => string };
	readonly page: { readonly code: string };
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

/** This device's config: the folder its commands run in (its make input carries it). */
const DeviceConfig = obj({ folder: str() });

const ThisDevice = Machine.familyMember("test.this-device", {
	version: 1,
	makers: "plugin",
	config: DeviceConfig,
	input: obj({ config: DeviceConfig }),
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
			thingFamilyMemberServer(self, ThisDevice, { run: async (config, command) => `${config.folder}: ${command}` });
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
		const part = entry.value.part as { run: (config: { folder: string }, command: string) => Promise<string> };
		assert.equal(await part.run({ folder: "/home" }, "ls"), "/home: ls");
		assert.deepEqual(w.errors, []);
	});

	it("report a member name taken twice; the first by plugin name keeps it", async () => {
		const first = defineFacet((_host, self) => thingFamilyMemberServer(self, ThisDevice, { run: async () => "a" }));
		const second = defineFacet((_host, self) => thingFamilyMemberServer(self, ThisDevice, { run: async () => "b" }));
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
			Scheduled.familyMember("test.planned", { ...data, defaultTicks: { everyone: ["schedule"] } }).name,
			"test.planned",
		);
		const Renamed = WorkspaceKind.evolve((e) => e.renameTick("managePeople", "roster"));
		Renamed.familyMember("test.team", { ...data, defaultTicks: { everyone: ["roster"] } });
		assert.throws(
			// @ts-expect-error the old spelling after a rename
			() => Renamed.familyMember("test.team", { ...data, defaultTicks: { everyone: ["managePeople"] } }),
			/"managePeople" is no tick for everyone/,
		);
		const NoTicks = WorkspaceKind.evolve((e) => e.removeTick("manageTicks"));
		assert.throws(
			// @ts-expect-error a removed tick
			() => NoTicks.familyMember("test.lean", { ...data, defaultTicks: { everyone: ["manageTicks"] } }),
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
			const run = async (_config: unknown, command: string) => command;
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

	it("takes, for a union of members, only a part every member takes: a loop over two members with one's part refused, each single call accepted (Astra r4; type tests)", () => {
		// Type tests only: never called.
		const typed = (self: FacetSelf) => {
			const data = { version: 1, leaf: false, makers: "plugin" } as const;
			const Desk = WorkspaceKind.familyMember("test.desk", { ...data, input: obj({ desk: str() }) });
			const Room = WorkspaceKind.familyMember("test.room", { ...data, input: obj({ room: str() }) });
			const prepareDesk = { making: async ({ input }: { input: { desk: string } }) => void input.desk.trim() };
			thingFamilyMemberServer(self, Desk, prepareDesk);
			thingFamilyMemberServer(self, Room, { making: async ({ input }) => void input.room.trim() });
			for (const member of [Desk, Room]) {
				// @ts-expect-error Room's make has no `desk`: a part only Desk takes
				thingFamilyMemberServer(self, member, prepareDesk);
				thingFamilyMemberServer(self, member, {});
			}
			const Host = defineThingFamily("test.host", {
				version: 1,
				ticks: { use: { label: label("use") } },
				familyMembers: familyMemberParts<HostParts>(),
			});
			const Key = defineThingFamily("test.key", {
				version: 1,
				ticks: { use: { label: label("use"), for: "agents" } },
				familyMembers: familyMemberParts<KeyParts>(),
			});
			const memberData = { version: 1, makers: "plugin", config: obj({}), input: obj({}) } as const;
			const SshHost = Host.familyMember("test.ssh-host", memberData);
			const SshKey = Key.familyMember("test.ssh-key2", memberData);
			const env = () => "/srv";
			const requestCode = () => "code";
			thingFamilyMemberHarness(self, SshHost, { env });
			thingFamilyMemberHarness(self, SshKey, { requestCode });
			thingFamilyMemberPage(self, SshHost, { title: "Host" });
			thingFamilyMemberPage(self, SshKey, { code: "Key" });
			for (const member of [SshHost, SshKey]) {
				// @ts-expect-error the login's worker part needs `requestCode`
				thingFamilyMemberHarness(self, member, { env });
				// @ts-expect-error the login's page part needs `code`
				thingFamilyMemberPage(self, member, { title: "Host" });
				thingFamilyMemberHarness(self, member, { env, requestCode });
				thingFamilyMemberPage(self, member, { title: "Both", code: "both" });
			}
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
				run: async (_config, command) => command,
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

describe("a member's declaration (target §7)", () => {
	it("refuses an input whose `config` is not the member's config schema, or is optional; `migrate` on version 1", () => {
		const Address = obj({ host: str() });
		assert.equal(
			Machine.familyMember("test.addressed", {
				version: 1,
				makers: "people",
				config: Address,
				input: obj({ config: Address }),
			}).name,
			"test.addressed",
		);
		assert.throws(
			() =>
				Machine.familyMember("test.copied", {
					version: 1,
					makers: "people",
					config: Address,
					input: obj({ config: obj({ host: str() }) }),
				}),
			/its input's config field must be required and its config schema itself/,
		);
		assert.throws(
			() =>
				// @ts-expect-error an optional config field: the types refuse it too
				Machine.familyMember("test.optional", {
					version: 1,
					makers: "people",
					config: Address,
					input: obj({ config: opt(Address) }),
				}),
			/its input's config field must be required/,
		);
		assert.throws(
			() =>
				Machine.familyMember("test.early", {
					version: 1,
					makers: "people",
					config: Address,
					input: obj({}),
					migrate: () => ({ host: "" }),
				}),
			/version 1 has no config to migrate/,
		);
	});

	it("types the input's `config` as the member's config, and a family's server functions as promises taking a context last (type tests)", () => {
		// Type tests only: never called.
		const typed = () => {
			// @ts-expect-error the input's config is not the member's config
			Machine.familyMember("test.mistyped", {
				version: 1,
				makers: "people",
				config: obj({ host: str() }),
				input: obj({ config: obj({ port: str() }) }),
			});
			defineThingFamily("test.sync", {
				version: 1,
				ticks: { use: { label: label("use") } },
				// @ts-expect-error a server function answering no promise
				familyMembers: familyMemberParts<{
					server: { run(command: string): string };
					worker: object;
					page: object;
				}>(),
			});
			defineThingFamily("test.contextless", {
				version: 1,
				ticks: { use: { label: label("use") } },
				// @ts-expect-error a server function taking no context last
				familyMembers: familyMemberParts<{
					server: { run(command: string): Promise<string> };
					worker: object;
					page: object;
				}>(),
			});
		};
		void typed;
	});
});

describe("a worker's shared family-member registry", () => {
	it("keeps every plugin's part of a member; one plugin's second part of a member is reported", async () => {
		const errors: HostError[] = [];
		const host: Host<P4Principal> = createHost<P4Principal>({
			readyTimeout: 2000,
			onError: (error) => errors.push(error),
		});
		try {
			const part = (shell: string) =>
				defineFacet((_host, self) => thingFamilyMemberHarness(self, ThisDevice, { shell }));
			const twice = defineFacet((_host, self) => {
				thingFamilyMemberHarness(self, ThisDevice, { shell: "zsh" });
				thingFamilyMemberHarness(self, ThisDevice, { shell: "fish" });
			});
			const loaded = await host.load(
				[
					{ name: "@earendil-works/p4-things", facet: thingsWorker },
					{ name: "test-b", facet: part("bash") },
					{ name: "test-a", facet: part("sh") },
					{ name: "test-c", facet: twice },
				],
				context,
			);
			assert.deepEqual(loaded.failed, []);
			const table = (await host.registry(FamilyMemberRegistries.worker, context)).value;
			const parts = table.get(Machine.name)?.get(ThisDevice.name);
			assert.deepEqual(
				[...(parts ?? [])].map(([plugin, entry]) => [plugin, (entry.part as { shell: string }).shell]).sort(),
				[
					["test-a", "sh"],
					["test-b", "bash"],
					["test-c", "zsh"],
				],
			);
			assert.ok(JSON.stringify(errors).includes("contributed twice"), JSON.stringify(errors));
		} finally {
			await host.close(context);
		}
	});
});
