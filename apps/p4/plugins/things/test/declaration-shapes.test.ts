// Declaration shapes the docs teach, against p4's types, so an example that stops compiling fails the check
// (the step-5 review's probe): a kind implementing an interface with `ticks: {}`, a worker part reading a registry from
// a host-lifetime object's `self`, workspace kinds without `version`, and a page make of a workspace through Make.

import assert from "node:assert/strict";
import { it } from "node:test";
import {
	type Context,
	contribute,
	defineFacet,
	type KindName,
	makeTick,
	mayMake,
	obj,
	oneOf,
	opt,
	plugin,
	type Reference,
	str,
	type ThingId,
	type Workspace,
	withTicks,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { thingHarness } from "@earendil-works/p4/v1/worker";

const codingPlugin = plugin("@earendil-works/p4-coding");

const environmentsPlugin = plugin("@earendil-works/p4-environments");

const providersPlugin = plugin("@earendil-works/p4-providers");

const label = (key: string) => ({ namespace: "t", key, params: [] });
const MachineV1 = environmentsPlugin.interface("machine", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	ticks: { use: { label: label("use"), for: "people" }, work: { label: label("work"), for: "agents" } },
	defaultTicks: { everyone: ["use"], agents: ["work"] },
});
const ThisDevice = environmentsPlugin.thing("this-device", {
	implements: MachineV1,
	version: 1,
	makers: "plugin",
	one: { name: "This device", input: {} },
	input: obj({}),
	ticks: {},
});
type Env = { readonly kind: KindName; env(thing: ThingId, ctx: Context): Promise<string> };
const MachineEnvs = environmentsPlugin.registry<readonly Env[], ReadonlyMap<string, Env>>("envs", { version: 1 });
export const worker = defineFacet((host, self) => {
	thingHarness(self, ThisDevice);
	self.contribute(MachineEnvs, [{ kind: ThisDevice.name, env: async () => "" }]);
	contribute(host, "@earendil-works/p4-environments.machine-part", (part) => {
		const envs = part.registry(MachineEnvs);
		thingHarness(part, MachineV1, (things) => ({
			namespace: { name: "m", description: String(things.filter((h) => envs.value.has(h.kind)).length) },
		}));
	});
});
const Provider = providersPlugin.interface("model-provider", {
	version: 1,
	ticks: { use: { label: label("use"), for: "agents" } },
});
export const OpenAI = providersPlugin.thing("openai", {
	implements: Provider,
	version: 1,
	makers: "people",
	input: obj({ attempt: str() }),
	ticks: {},
});
export const Project = codingPlugin.workspace("project", {
	leaf: false,
	makers: "people",
	madeIn: [ids.kind("@earendil-works/p4-coding.coding")],
	input: obj({ folder: str(), machine: opt(str()) }),
	defaultTicks: { everyone: [makeTick(ThisDevice), "link", "hide", "rename"] },
	showsPeople: true,
	showsThings: true,
});
export const Coding = codingPlugin.workspace("coding", {
	leaf: false,
	makers: "people",
	input: obj({}),
	defaultTicks: { everyone: [makeTick(Project)] },
});
export async function start(ws: Reference<typeof Workspace>, ctx: Context) {
	const make = withTicks(ws, "make");
	// `present` gives `makes`: an inert holder has none.
	const makes = ws.makes?.value ?? [];
	if (make === undefined || !mayMake(makes, Project)) return undefined;
	return make.makeWorkspace({ kind: Project.name, name: "S", input: { folder: "/x" } }, ctx);
}

it("declares the docs' kinds, interfaces and workspace kinds as written", () => {
	assert.deepEqual(
		[ThisDevice.name, OpenAI.name, Project.name, Coding.name, typeof start],
		[
			"@earendil-works/p4-environments.this-device",
			"@earendil-works/p4-providers.openai",
			"@earendil-works/p4-coding.project",
			"@earendil-works/p4-coding.coding",
			"function",
		],
	);
});
