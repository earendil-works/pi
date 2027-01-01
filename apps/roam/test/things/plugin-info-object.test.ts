// `PluginInfo` and `OffPlugins` (`src/things/plugin-info-object.ts`): every signed-in person reads one plugin's manifest
// fields by name (the chosen row holding it, never a refused one; `null` with none) and the names of the chosen plugins
// that are off, sorted, both live as the judged discovery changes; a session's agent and the server are refused. The
// base's runtime is the test's own: its discovery a followed value, its rows' `byName` looking that value up. One host
// for the file: each case starts from the same rows (set in `beforeEach`) and reads them as the same person.

import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	OffPlugins,
	type PiRoamPrincipal,
	type PluginFacet,
	PluginInfo,
	type PluginName,
	type PluginRowV2,
	type PluginSwitch,
	type PluginVerdict,
	until,
} from "@earendil-works/pi-roam/v1";
import { type DiscoveryRows, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, standInConfig } from "@earendil-works/pi-roam/v1/testing";
import { FollowedValue } from "../../src/followed-value.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { type World, world } from "./world.ts";

/** The judged discovery the test's runtime serves. */
const discovery = new FollowedValue<DiscoveryRows>({ plugins: [], problems: [] });
let w: World;
let leo: PiRoamPrincipal;

/** A row of folder `folder` whose manifest names `name`, with its verdict and switch. */
function row(
	folder: string,
	name: string,
	verdict: PluginVerdict = { kind: "chosen" },
	pluginSwitch: PluginSwitch | null = { kind: "free", on: true, from: "default" },
): PluginRowV2 {
	return {
		plugin: ids.pluginPath(folder),
		root: "/owner",
		rootRequired: false,
		dir: `/owner/${folder}`,
		facets: ["server"],
		origin: "yours",
		manifest: {
			name: name as PluginName,
			version: "1.0.0",
			title: `${folder} title`,
			description: `The ${folder} plugin.`,
			icon: null,
			requires: [],
			default: "on",
		},
		warnings: [],
		docs: { readme: false, changelog: false },
		verdict,
		switch: verdict.kind === "chosen" ? pluginSwitch : null,
	};
}

/** The base's runtime as far as these objects read it: the machine, the judged discovery and its `byName`. */
const RUNTIME: PluginFacet<PiRoamPrincipal> = {
	name: "pi.server",
	facet: defineFacet((host) =>
		host.serve(ServerRuntime, {
			compose: () =>
				// The things plugin reads its machine, these objects the plugins' discovery and rows only.
				({
					machine: { user: "ann", hostname: "test" },
					config: standInConfig(),
					plugins: {
						discovery: discovery.attach,
						rows: () => ({
							byName: (name: PluginName) =>
								discovery.value.plugins.find(
									(each) => each.verdict.kind === "chosen" && each.manifest?.name === name,
								),
						}),
					},
				}) as unknown as ServerRuntime,
		}),
	),
};

before(async () => {
	w = await world(context, [RUNTIME]);
	const store = await w.host.get(ThingsStore, {}, context);
	const id = await store.createPerson(
		{ name: "Leo", madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
		context,
	);
	leo = { kind: "person", person: id, name: "Leo" };
});

after(() => w.close(context));

beforeEach(() => {
	discovery.set({
		plugins: [
			row("polls", "acme.polls"),
			row("copy", "acme.polls", { kind: "refused", reason: 'plugin.json: "acme.polls" is also claimed' }),
			row("tally", "acme.tally", { kind: "chosen" }, { kind: "free", on: false, from: "app" }),
			row(
				"board",
				"acme.board",
				{ kind: "chosen" },
				{ kind: "locked", on: false, by: { kind: "base", reason: "x" } },
			),
			row("broken", "acme.broken", { kind: "refused", reason: "plugin.json: version: missing" }),
		],
		problems: [],
	});
});

/** `fn` with `principal`'s scope. */
function as<T>(principal: PiRoamPrincipal, fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return w.host.root(fn, context, { principal });
}

describe("PluginInfo", () => {
	it("answers the chosen row's manifest fields and origin by name, null for a name only a refused row holds", async () => {
		await as(leo, async (ctx) => {
			const polls = await ctx.get(PluginInfo, { name: "acme.polls" as PluginName });
			assert.deepEqual(polls.info.value, {
				name: "acme.polls",
				version: "1.0.0",
				title: "polls title",
				description: "The polls plugin.",
				icon: null,
				origin: "yours",
			});
			const broken = await ctx.get(PluginInfo, { name: "acme.broken" as PluginName });
			assert.equal(broken.info.value, null);
			const none = await ctx.get(PluginInfo, { name: "acme.none" as PluginName });
			assert.equal(none.info.value, null);
		});
	});

	it("follows the judged discovery: a manifest edit, and the name gone", async () => {
		await as(leo, async (ctx) => {
			const polls = await ctx.get(PluginInfo, { name: "acme.polls" as PluginName });
			const [first, ...rest] = discovery.value.plugins;
			const retitled = { ...first!, manifest: { ...first!.manifest!, title: "Polls" } };
			discovery.set({ plugins: [retitled, ...rest], problems: [] });
			assert.equal((await until(polls.info, (info) => info?.title === "Polls", ctx))?.title, "Polls");
			discovery.set({ plugins: rest, problems: [] });
			assert.equal(await until(polls.info, (info) => info === null, ctx), null);
		});
	});
});

describe("OffPlugins", () => {
	it("lists the chosen plugins whose switch is off, sorted, live", async () => {
		await as(leo, async (ctx) => {
			const off = await ctx.get(OffPlugins, {});
			assert.deepEqual(off.names.value, ["acme.board", "acme.tally"]);
			discovery.set({ plugins: discovery.value.plugins.slice(0, 2), problems: [] });
			assert.deepEqual(await until(off.names, (names) => names.length === 0, ctx), []);
		});
	});
});

describe("who reads them", () => {
	it("refuses a session's agent and the server", async () => {
		const forbidden = (error: unknown) => isChordError(error) && error.code === "forbidden";
		const agent: PiRoamPrincipal = { kind: "worker", session: ids.session("s1") };
		const reads: ((ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>)[] = [
			(ctx) => ctx.get(PluginInfo, { name: "acme.polls" as PluginName }, { readyTimeout: 500 }),
			(ctx) => ctx.get(OffPlugins, {}, { readyTimeout: 500 }),
		];
		for (const read of reads) {
			await assert.rejects(as(agent, read), forbidden, "an agent refused");
			await assert.rejects(w.host.root(read, context), forbidden, "the server refused");
		}
	});
});
