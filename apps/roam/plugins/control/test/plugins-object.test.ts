// `pi.control.plugins` (`plugins-object.ts`, target §21) on a server host with the things plugin (its
// owner check) and a base view the test drives: the owner holds it and every other caller is refused; each member
// follows the base's value live; a held object attaches to each value once (the lists to theirs only while watched) and
// its release detaches every observer, so nothing runs while nobody holds it; its activation starts the bases' recording; `apply()` is the base's apply path
// and answers the record's number; `supervised` is the base's, and `restart()` restarts a supervised server after its
// answer and is refused on one no supervisor would start again, and on a checkout the server would not start on (the
// base's start check), saying each problem; the chip's status and each plugin's state are served, the lists told row
// by row (the errors pages hit among them), the plugin folders a window at a time (`more` grows it, and a later holder gets the grown window); one listed
// plugin's details, texts and topics are read through the base's reader at its row's location (an unknown row, or a
// topic it doesn't list, refused).

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import {
	type ApplyRecord,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type HostFailures,
	isChordError,
	type PageError,
	type PiRoamPrincipal,
	type PluginMarks,
	type PluginRowV2,
	type PluginsPolicy,
	until,
} from "@earendil-works/pi-roam/v1";
import {
	type AppliedIdentity,
	type ApplyResult,
	type DiscoveryRows,
	type OwedState,
	type PageErrorsView,
	type PluginRows,
	ServerRuntime,
	type StartCheck,
	type SwitchProjection,
} from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, person, standInConfig, within } from "@earendil-works/pi-roam/v1/testing";
import { FollowedValue } from "../../../test/followed.ts";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { ControlPlugins, TOPICS_PAGE } from "../contract.ts";
import controlServer from "../server.ts";
import { SourcesBase } from "./sources-base.ts";

/** A clean record numbered `seq`. */
const recordOf = (seq: number): ApplyRecord => ({
	seq,
	appliedAt: ids.epochMs(seq),
	steps: [],
	stopped: null,
	restartNeeded: [],
	comparison: { kind: "compared" },
});

/** An error pages hit in plugin `a`. */
const PAGE_ERROR: PageError = {
	id: 1,
	plugin: ids.pluginPath("a"),
	kind: "render",
	message: "TypeError: x",
	where: "web.tsx:1:2",
	component: "A",
	stack: ["at A (a/web.tsx:1:2)"],
	count: 1,
	pages: 1,
	first: ids.epochMs(1),
	last: ids.epochMs(1),
	by: { kind: "person", person: ids.person("ann") },
	name: "Ann",
	owner: true,
};

/** A plugin folder with a README, a CHANGELOG and topics, which the rows point at. */
let folder: string;

before(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-control-plugin-")));
	await mkdir(join(folder, "docs"));
	await writeFile(join(folder, "README.md"), "# A\n\nThe a plugin.\n");
	await writeFile(join(folder, "CHANGELOG.md"), "## [1.0.0]\n");
	for (let at = 0; at <= TOPICS_PAGE; at++)
		await writeFile(join(folder, "docs", `t${String(at).padStart(3, "0")}.md`), "x");
});

after(() => rm(folder, { recursive: true, force: true }));

/** Plugin folder `plugin` of root `/r` at the test's folder, chosen, its manifest naming `acme.<plugin>` (none for `a`). */
function rowOf(plugin: string): PluginRowV2 {
	return {
		plugin: ids.pluginPath(plugin),
		root: "/r",
		rootRequired: false,
		dir: folder,
		facets: ["web"],
		origin: "yours",
		manifest:
			plugin === "a"
				? null
				: {
						name: ids.plugin(`acme.${plugin}`),
						version: "1.0.0",
						title: plugin,
						description: "x",
						icon: null,
						requires: [ids.plugin("acme.base")],
						default: "on",
					},
		warnings: plugin === "a" ? [] : ['unknown field "x"'],
		docs: { readme: true, changelog: true },
		verdict: { kind: "chosen" },
		switch: { kind: "free", on: true, from: "default" },
	};
}

/**
 * The base's view as the test drives it (a supervised server's when `supervised`, its checkout as `check` says), and
 * what the object asked of it.
 */
function base(supervised = false, check: StartCheck = { kind: "ready" }) {
	const values = {
		marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], restart: [], set: false, base: [] }),
		discovery: new FollowedValue<DiscoveryRows>({ plugins: [rowOf("a")], problems: [] }),
		applied: new FollowedValue<AppliedIdentity>({ kinds: {} }),
		owed: new FollowedValue<OwedState>({ plugins: {}, repositories: [] }),
		projection: new FollowedValue<SwitchProjection>([]),
		failures: new FollowedValue<HostFailures[]>([{ host: { kind: "server" }, failed: [] }]),
		pageErrors: new FollowedValue<PageErrorsView>({ errors: [], dropped: 0 }),
		lastApply: new FollowedValue<ApplyRecord | null>(null),
		policy: new FollowedValue<PluginsPolicy>({ ownFolder: { on: true, origin: null }, change: { kind: "same" } }),
	};
	const asked = { recordBases: 0, applies: 0, restarts: 0, checks: 0 };
	const runtime = {
		machine: { user: "ann", hostname: "test" },
		config: standInConfig(),
		supervised,
		restart: () => void asked.restarts++,
		startCheck: async () => {
			asked.checks++;
			return check;
		},
		plugins: {
			// No plugin source listed: the sources object's own test drives them.
			sources: new SourcesBase().sources,
			marks: values.marks.attach,
			discovery: values.discovery.attach,
			failures: values.failures.attach,
			pageErrors: values.pageErrors.attach,
			applied: values.applied.attach,
			owed: values.owed.attach,
			projection: values.projection.attach,
			lastApply: values.lastApply.attach,
			policy: values.policy.attach,
			recordBases: () => void asked.recordBases++,
			// The lookups `pi.control.plugins` reads, over the discovery the test drives.
			rows: () =>
				({
					byPath: (plugin, root) =>
						values.discovery.value.plugins.find((row) => row.plugin === plugin && row.root === root),
					location: (plugin, root) =>
						values.discovery.value.plugins.some((row) => row.plugin === plugin && row.root === root)
							? { dir: folder, makerDir: folder, layout: "directory" as const }
							: undefined,
					neededBy: (name) => (name === "acme.base" ? [] : [ids.plugin("acme.user")]),
					byName: () => undefined,
				}) as Pick<PluginRows, "byPath" | "location" | "neededBy" | "byName">,
		},
		apply: async (): Promise<ApplyResult> => {
			asked.applies++;
			const record = recordOf(asked.applies);
			values.lastApply.set(record);
			return {
				steps: [],
				stopped: undefined,
				restartNeeded: [],
				comparison: { kind: "compared" },
				record,
				manifests: [],
			};
		},
	};
	const facet = defineFacet((host) =>
		// The parts of the base's runtime the things plugin and `pi.control.plugins` read.
		host.serve(ServerRuntime, { compose: () => runtime as unknown as ServerRuntime }),
	);
	return { values, asked, facet };
}

let w: World;
let b: ReturnType<typeof base>;
let owner: PiRoamPrincipal;

/** The world over `b`, and its owner. */
async function start(): Promise<void> {
	w = await world(context, [
		{ name: "pi.server", facet: b.facet },
		{ name: "pi.control", facet: controlServer },
	]);
	owner = await machineOwner(w, context);
}

beforeEach(async () => {
	b = base();
	await start();
});

afterEach(() => w.close(context));

/** Asserts `call` rejects as `invalid`, saying `what` otherwise. */
async function refusedInvalid(call: Promise<unknown>, what: string): Promise<void> {
	const error = await call.then(
		() => undefined,
		(thrown: unknown) => thrown,
	);
	assert.ok(isChordError(error) && error.code === "invalid", what);
}

/** Every value's observers, by member. */
function observers(): Record<string, number> {
	return Object.fromEntries(Object.entries(b.values).map(([name, value]) => [name, value.observers]));
}

describe("pi.control.plugins", () => {
	it("is the owner's: every other person, an agent and the server are refused", async () => {
		const leo = await person(w, { name: "Leo" }, context);
		const refused = async (principal: PiRoamPrincipal) => {
			await assert.rejects(
				w.host.root((ctx) => ctx.get(ControlPlugins, {}, { readyTimeout: 500 }), context, { principal }),
				(error) => isChordError(error) && error.code === "forbidden",
			);
		};
		await refused(leo);
		await refused({ kind: "worker", session: ids.session("s1") });
		await refused({ kind: "server" });
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				assert.deepEqual(ref.status.value, { kind: "none" });
			},
			context,
			{ principal: owner },
		);
	});

	it("follows each base value live, starts the bases' recording, and detaches everything at its release", async () => {
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				// The lists' values only while a list is watched; the discovery and what is owed for `toApply` (over every
				// row), the discovery once more for the plugin sources' rows (each source's plugins: their object is live
				// from the start).
				assert.deepEqual(observers(), {
					marks: 1,
					discovery: 2,
					failures: 1,
					pageErrors: 0,
					applied: 0,
					owed: 1,
					// The details' switches, from the start.
					projection: 1,
					lastApply: 1,
					policy: 1,
				});
				assert.equal(b.asked.recordBases, 1);
				(await ref.plugins.watch(ctx)).start(async () => {});
				(await ref.failing.watch(ctx)).start(async () => {});
				await until(ref.plugins, (list) => list.rows.length === 1, within("the plugins", ctx));
				assert.deepEqual(ref.plugins.value.rows, [
					{
						plugin: "a",
						root: "/r",
						origin: "yours",
						rootRequired: false,
						manifest: null,
						warnings: 0,
						needs: 0,
						state: { kind: "loaded" },
						switch: { kind: "free", on: true, from: "default" },
					},
				]);
				b.values.marks.set({
					dirty: [ids.pluginPath("a")],
					install: [],
					restart: [],
					set: false,
					base: ["/p4/src/app.ts"],
				});
				await until(ref.marks, (marks) => marks.dirty.includes(ids.pluginPath("a")), within("the marks", ctx));
				assert.deepEqual(ref.marks.value.base, ["/p4/src/app.ts"]);
				await until(ref.status, (status) => status.kind === "restart", within("restart needed", ctx));
				await until(
					ref.plugins,
					(list) => list.rows[0]?.state.kind === "changed",
					within("its state changed", ctx),
				);
				b.values.failures.set([
					{ host: { kind: "server" }, failed: [{ plugin: ids.pluginPath("a"), lines: ["a: broken"] }] },
				]);
				await until(ref.failing, (list) => list.rows.length === 1, within("the failing plugin", ctx));
				assert.deepEqual(ref.failing.value.rows, [
					{ plugin: "a", hostKey: "server", host: { kind: "server" }, lines: ["a: broken"] },
				]);
				assert.deepEqual(ref.plugins.value.rows[0]?.state, { kind: "failed", changedSince: true });
				// The errors pages hit, a row each, while watched; a plugin with some stays loaded (it runs).
				(await ref.pageErrors.watch(ctx)).start(async () => {});
				b.values.pageErrors.set({ errors: [PAGE_ERROR], dropped: 0 });
				await until(ref.pageErrors, (list) => list.rows.length === 1, within("the page error", ctx));
				assert.deepEqual(ref.pageErrors.value.rows, [PAGE_ERROR]);
				await until(ref.status, (status) => status.kind === "failed", within("the chip's failure", ctx));
				assert.deepEqual(ref.status.value, { kind: "failed", count: 1 });
				// The device policy over plugins, followed: a problem in its file is the chip's, below a failure.
				const invalid: PluginsPolicy = {
					ownFolder: { on: false, origin: "/etc/pi/pi.json" },
					change: {
						kind: "invalid",
						problems: ["/etc/pi/pi.json /plugins/deny/0: pi.ssh is both required and denied"],
					},
				};
				b.values.policy.set(invalid);
				await until(ref.policy, (policy) => policy.change.kind === "invalid", within("the device policy", ctx));
				assert.deepEqual(ref.policy.value, invalid);
				b.values.failures.set([{ host: { kind: "server" }, failed: [] }]);
				await until(ref.status, (status) => status.kind === "policy", within("the chip's device policy", ctx));
				ref.release();
			},
			context,
			{ principal: owner },
		);
		// The object ends with its last holder: no value is followed any more but the discovery, which the plugin
		// sources' object (live from the start, for its routines) follows for its rows.
		await eventually(observers, (counts) =>
			Object.entries(counts).every(([name, n]) => n === (name === "discovery" ? 1 : 0)),
		);
	});

	it("windows the plugin folders: more grows the window, and a later holder gets the grown one", async () => {
		const many = Array.from({ length: 201 }, (_, at) => rowOf(`p${String(at).padStart(3, "0")}`));
		b.values.discovery.set({ plugins: many, problems: [] });
		const shown = (ctx: Parameters<Parameters<World["host"]["root"]>[0]>[0]) => async () => {
			const ref = await ctx.get(ControlPlugins, {});
			(await ref.plugins.watch(ctx)).start(async () => {});
			await until(ref.plugins, (list) => list.rows.length > 0, within("the plugins", ctx));
			return ref;
		};
		await w.host.root(
			async (ctx) => {
				const ref = await shown(ctx)();
				assert.equal(ref.plugins.value.rows.length, 200);
				assert.equal(ref.plugins.value.moreAfter, true);
				await ref.more(ctx);
				await until(ref.plugins, (list) => list.rows.length === 201, within("the next window", ctx));
				await w.host.root(
					async (later) => {
						const second = await shown(later)();
						assert.equal(second.plugins.value.rows.length, 201, "the grown window");
					},
					context,
					{ principal: owner },
				);
			},
			context,
			{ principal: owner },
		);
	});

	it("reads one listed plugin's details, texts and topics; an unknown row and an unlisted topic refused", async () => {
		b.values.discovery.set({ plugins: [rowOf("a"), rowOf("b")], problems: [] });
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				const key = { plugin: ids.pluginPath("b"), root: "/r" };
				assert.deepEqual(await ref.details(key, ctx), {
					warnings: ['unknown field "x"'],
					requires: ["acme.base"],
					// No chosen plugin holds it here: missing, so needed.
					lacking: [{ plugin: "acme.base", state: "missing", source: null, atLeast: null }],
					neededBy: ["acme.user"],
					docs: { readme: true, changelog: true },
					folder,
					// The stand-in base names none.
					writtenFor: null,
				});
				assert.deepEqual(await ref.file({ ...key, file: { kind: "readme" } }, ctx), {
					kind: "text",
					text: "# A\n\nThe a plugin.\n",
				});
				assert.deepEqual(await ref.file({ ...key, file: { kind: "topic", topic: "t001" } }, ctx), {
					kind: "text",
					text: "x",
				});
				const first = await ref.topics({ ...key, after: null }, ctx);
				assert.equal(first.topics.length, TOPICS_PAGE);
				assert.deepEqual(first.topics[0], { topic: "t000", bytes: 1, unshown: null });
				assert.equal(first.more, true);
				const rest = await ref.topics({ ...key, after: first.topics.at(-1)!.topic }, ctx);
				assert.deepEqual(
					rest.topics.map(({ topic }) => topic),
					[`t${TOPICS_PAGE}`],
				);
				assert.equal(rest.more, false);
				await refusedInvalid(
					ref.details({ plugin: ids.pluginPath("b"), root: "/other" }, ctx),
					"an unknown row refused",
				);
				await refusedInvalid(
					ref.file({ ...key, file: { kind: "topic", topic: "missing" } }, ctx),
					"a topic outside the listing: invalid",
				);
				await refusedInvalid(
					ref.file({ ...key, file: { kind: "topic", topic: "../README" } }, ctx),
					"a topic outside the listing: invalid",
				);
				await refusedInvalid(
					ref.topics({ plugin: ids.pluginPath("z"), root: "/r", after: null }, ctx),
					"an unknown row refused",
				);
			},
			context,
			{ principal: owner },
		);
	});

	it("applies through the base's one apply path and answers the record's number, which arrives as lastApply", async () => {
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				assert.deepEqual(await ref.apply({}, ctx), { seq: 1 });
				await until(ref.lastApply, (last) => last?.seq === 1, within("the record", ctx));
				assert.equal(b.asked.applies, 1);
			},
			context,
			{ principal: owner },
		);
	});

	it("says the server is not supervised and refuses a restart there, which would only stop it", async () => {
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				assert.equal(ref.supervised.value, false);
				await assert.rejects(
					ref.restart({}, ctx),
					(error) => isChordError(error) && error.code === "unavailable",
					"a restart refused without a supervisor",
				);
			},
			context,
			{ principal: owner },
		);
		assert.equal(b.asked.restarts, 0);
	});

	it("restarts a supervised server once its answer is out", async () => {
		await w.close(context);
		b = base(true);
		await start();
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				assert.equal(ref.supervised.value, true);
				assert.deepEqual(await ref.restart({}, ctx), {});
			},
			context,
			{ principal: owner },
		);
		await eventually(
			() => b.asked.restarts,
			(restarts) => restarts === 1,
		);
		assert.equal(b.asked.checks, 1, "checked before");
	});

	it("refuses a restart onto a checkout the server would not start on, saying each problem; it keeps running", async () => {
		await w.close(context);
		const stale = "built files are older than their sources (packages/ai/dist/x.js): run `npm run build` in /r";
		b = base(true, { kind: "unbuilt", problems: [stale] });
		await start();
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				await assert.rejects(
					ref.restart({}, ctx),
					(error) =>
						isChordError(error) &&
						error.code === "unavailable" &&
						error.message.includes("it keeps running") &&
						error.message.includes(`- ${stale}`),
					"refused with the problem and what to run",
				);
			},
			context,
			{ principal: owner },
		);
		assert.equal(b.asked.restarts, 0);
	});

	// Opus, ERNDL-1843 W1 review: a restart started into a start the device policy's file would refuse.
	it("refuses a restart while the start would refuse the device policy's file, saying each problem; it keeps running", async () => {
		await w.close(context);
		const problem = "/etc/pi/pi.json /plugins/deny/0: pi.ssh is both required and denied";
		b = base(true, { kind: "policy", problems: [problem] });
		await start();
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				await assert.rejects(
					ref.restart({}, ctx),
					(error) =>
						isChordError(error) &&
						error.code === "unavailable" &&
						error.message.includes("the device policy has a problem the start would refuse; it keeps running") &&
						error.message.includes(`- ${problem}`),
					"refused with the device policy's problem",
				);
			},
			context,
			{ principal: owner },
		);
		assert.equal(b.asked.restarts, 0);
	});

	it("refuses a topic the plugin doesn't list before reading anything, also one longer than a file name", async () => {
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				await refusedInvalid(
					ref.file(
						{ plugin: ids.pluginPath("a"), root: "/r", file: { kind: "topic", topic: "x".repeat(500) } },
						ctx,
					),
					"a topic outside the listing: invalid",
				);
			},
			context,
			{ principal: owner },
		);
	});
});
