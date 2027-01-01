// `pi.control.sources` (`sources-object.ts`, target §21 "Plugin sources") on a server host with the things plugin and
// a base the test drives (`sources-base.ts`): a lookup's inert preview waits as a ticket an install takes whole (a
// newer lookup, a cancel, the expiry and the object's end discard only a ticket still waiting; a lookup or an add its
// caller left discards its copy); the rows come by key; an install turns on only what its preview offered, through the
// switch after its rollout (none when it didn't go through); what an install brings along is in its preview, its one
// ticket and its answer, and comes on with it; `add` looks up and installs in one call; a removal names who needed its
// plugins before it (nobody when it wasn't removed); an update stages exactly what the last check found (none staged
// against a newer record than its target was chosen from; one source without a check result resolved now, also one
// running nothing, nothing submitted when it resolves to what runs, a pinned one not fetched); Retry follows the
// source (no stage for a drop, nothing for a ready current one); the live reconcile gives an owner's source that needs
// work one attempt, never an admin's, a failed or a pending one; the update checks ask only sources that follow
// something, are admitted and run a copy, their results shown while they judged what is listed now; the schedule
// checks once at a start; the app's switch persists across a close and an open of the store, and is refused while
// pi.json sets it; the chip counts the updates; the `pi-roam plugin` commands check their arguments and answer a
// change's lines. Each case its own world: every case drives the base's list.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import {
	type ApplyRecord,
	type Context,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type HostFailures,
	isChordError,
	type JsonValue,
	type PluginMarks,
	type PluginRowV2,
	type PluginSourceKey,
	type PluginsPolicy,
	until,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import {
	type AppliedIdentity,
	type DiscoveryRows,
	type OwedState,
	ServerCommands,
	ServerRuntime,
	type SwitchProjection,
} from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, standInConfig, within } from "@earendil-works/pi-roam/v1/testing";
import { FollowedValue } from "../../../test/followed.ts";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { ControlPlugins } from "../contract.ts";
import controlServer from "../server.ts";
import { SourcesObject } from "../sources-object.ts";
import { listedSource, SourcesBase, stagedSource } from "./sources-base.ts";

const POLLS = "npm:@acme/polls";
const KEY = POLLS as PluginSourceKey;

let w: World;
let base: SourcesBase;
let discovery: FollowedValue<DiscoveryRows>;

/** The world again, its base's sources `sources`. */
async function reopened(sources: SourcesBase["sources"]): Promise<World> {
	await w.close(context);
	return opened(undefined, sources);
}

/** The world over `base` and `discovery`, its store at `at` when given (else a store of its own). */
async function opened(at?: string, sources = base.sources): Promise<World> {
	const runtime = {
		machine: { user: "ann", hostname: "test" },
		config: standInConfig(),
		supervised: false,
		plugins: {
			sources,
			change: base.change,
			discovery: discovery.attach,
			// What the chip reads besides the sources: nothing changed, failed or restricted.
			marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], restart: [], set: false, base: [] }).attach,
			failures: new FollowedValue<HostFailures[]>([]).attach,
			policy: new FollowedValue<PluginsPolicy>({ ownFolder: { on: true, origin: null }, change: { kind: "same" } })
				.attach,
			lastApply: new FollowedValue<ApplyRecord | null>(null).attach,
			// The details' switches: none projected; nothing owed.
			projection: new FollowedValue<SwitchProjection>([]).attach,
			owed: new FollowedValue<OwedState>({ plugins: {}, repositories: [] }).attach,
			applied: new FollowedValue<AppliedIdentity>({ kinds: {} }).attach,
			recordBases: () => {},
		},
	};
	const facet = defineFacet((host) => {
		// The parts of the base's runtime the things plugin and `pi.control.sources` read.
		host.serve(ServerRuntime, { compose: () => runtime as unknown as ServerRuntime });
		// The commands by name, as the server composes them.
		host.serve(ServerCommands, {
			compose: (table) => new Map(table.map(({ value }) => [value.name, value] as const)),
		});
	});
	return world(
		context,
		[
			{ name: "pi.server", facet },
			{ name: "pi.control", facet: controlServer },
		],
		at === undefined ? {} : { at },
	);
}

beforeEach(async () => {
	base = new SourcesBase();
	discovery = new FollowedValue<DiscoveryRows>({ plugins: [], problems: [] });
	w = await opened();
});

afterEach(() => {
	mock.restoreAll();
	return w.close(context);
});

/** A server root's context. */
type Root = Parameters<Parameters<World["host"]["root"]>[0]>[0];

/** The sources object as server code holds it. */
function held(ctx: Root) {
	return ctx.get(SourcesObject, {});
}

/** Runs `work` with the sources object, as server code. */
function withSources<T>(work: (sources: Awaited<ReturnType<typeof held>>, ctx: Root) => Promise<T>): Promise<T> {
	return w.host.root(async (ctx) => work(await held(ctx), ctx), context);
}

/** A chosen plugin row of folder `plugin` under link `link`, its manifest naming `name` requiring `requires`. */
function pluginRow(link: string, name: string, requires: readonly string[] = []): PluginRowV2 {
	return {
		plugin: ids.pluginPath(link),
		root: "/sources",
		rootRequired: false,
		dir: `/copies/${link}`,
		facets: ["server"],
		origin: "installed",
		manifest: {
			name: ids.plugin(name),
			version: "1.0.0",
			title: name,
			description: `The ${name} plugin.`,
			icon: null,
			requires: requires.map((each) => ids.plugin(each)),
			default: "on",
		},
		warnings: [],
		docs: { readme: false, changelog: false },
		verdict: { kind: "chosen" },
		switch: { kind: "free", on: true, from: "default" },
	};
}

describe("a lookup and its install", () => {
	it("a lookup answers the inert preview and its ticket; the install takes the ticket and adds the staged copy", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls", ["acme.base"], ["acme.base"]);
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.equal(preview.kind, "ready");
			if (preview.kind !== "ready") return;
			assert.deepEqual(preview.plugins, [
				{
					name: "acme.polls",
					title: "acme.polls",
					description: "The acme.polls plugin.",
					version: "1.2.0",
					requires: [{ name: "acme.base", state: "missing" }],
				},
			]);
			const answer = await sources.install({ ticket: preview.ticket, turnOn: [] }, ctx);
			assert.equal(answer.kind, "installed");
			assert.deepEqual(base.asked.submits, [[{ kind: "add", staged, turnOn: [] }]]);
			const again = await sources.install({ ticket: preview.ticket, turnOn: [] }, ctx);
			assert.equal(again.kind, "refused", "a ticket is taken once");
			assert.deepEqual(base.asked.discards, [], "an install keeps its copy");
		});
	});

	it("a newer lookup of the same source discards the waiting ticket's copy", async () => {
		const first = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, first);
		await withSources(async (sources, ctx) => {
			const older = await sources.lookUp({ source: POLLS }, ctx);
			base.stagings.set(POLLS, stagedSource(POLLS, "1.3.0", "acme.polls"));
			await sources.lookUp({ source: POLLS }, ctx);
			await eventually(
				() => base.asked.discards,
				(discards) => discards.includes(first),
			);
			assert.ok(older.kind === "ready");
			assert.equal((await sources.install({ ticket: older.ticket, turnOn: [] }, ctx)).kind, "refused");
		});
	});

	// Design §2.3 (Opus, ERNDL-1737 5a/5b review S3): a declined preview's copy waited for its hour.
	it("a cancel drops a waiting ticket and discards its copy at once; a ticket gone or taken is nothing", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(preview.kind === "ready");
			await sources.cancel({ ticket: preview.ticket }, ctx);
			assert.deepEqual(base.asked.discards, [staged]);
			await sources.cancel({ ticket: preview.ticket }, ctx);
			assert.deepEqual(base.asked.discards, [staged], "discarded once");
			assert.equal((await sources.install({ ticket: preview.ticket, turnOn: [] }, ctx)).kind, "refused");
		});
	});

	// Astra, ERNDL-1737 5a/5b review (8): a lookup whose caller left while it staged kept its copy until the next start.
	it("a lookup whose caller left while it staged discards the copy", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		const stage = base.sources.stage;
		mock.method(base.sources, "stage", async (...args: Parameters<typeof stage>) => {
			entered.resolve();
			await gate.promise;
			return stage(...args);
		});
		await withSources(async (sources, ctx) => {
			const caller = withCancel(ctx);
			const looked = sources.lookUp({ source: POLLS }, caller.context);
			await entered.promise;
			caller.cancel(new Error("left"));
			await assert.rejects(looked);
			gate.resolve();
			await eventually(
				async () => base.asked.discards,
				(discards) => discards.length === 1,
			);
			assert.deepEqual(base.asked.discards, [staged]);
		});
	});

	// Opus and Astra, ERNDL-1737 final review (M3 / 8): `add` staged outside the lane's cleanup.
	it("an add whose caller left while it staged discards the copy", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		const stage = base.sources.stage;
		mock.method(base.sources, "stage", async (...args: Parameters<typeof stage>) => {
			entered.resolve();
			await gate.promise;
			return stage(...args);
		});
		await withSources(async (sources, ctx) => {
			const caller = withCancel(ctx);
			const added = sources.add({ source: POLLS, turnOn: [] }, caller.context);
			await entered.promise;
			caller.cancel(new Error("left"));
			await assert.rejects(added);
			gate.resolve();
			await eventually(
				async () => base.asked.discards,
				(discards) => discards.length === 1,
			);
			assert.deepEqual(base.asked.discards, [staged]);
		});
	});

	it("a source listed already is answered listed, a text that is no source refused; nothing staged", async () => {
		base.list([listedSource(POLLS)]);
		await withSources(async (sources, ctx) => {
			assert.deepEqual(await sources.lookUp({ source: POLLS }, ctx), { kind: "listed", source: KEY });
			assert.equal((await sources.lookUp({ source: "polls" }, ctx)).kind, "refused");
			assert.deepEqual(base.asked.stages, []);
		});
	});

	it("an install turning on a plugin its preview didn't offer is refused, its copy discarded", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls", ["acme.base"], ["acme.base"]);
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(preview.kind === "ready");
			const answer = await sources.install({ ticket: preview.ticket, turnOn: [ids.plugin("acme.other")] }, ctx);
			assert.equal(answer.kind, "refused");
			assert.deepEqual(base.asked.discards, [staged]);
			assert.deepEqual(base.asked.submits, []);
		});
	});

	it("an install turning on what its preview offered asks the switch after its rollout, its answer carried", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls", ["acme.base"], ["acme.base"]);
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(preview.kind === "ready");
			const turnOn = [ids.plugin("acme.base")];
			const answer = await sources.install({ ticket: preview.ticket, turnOn }, ctx);
			assert.deepEqual(base.asked.submits, [[{ kind: "add", staged, turnOn }]]);
			assert.deepEqual(base.asked.changes, [{ kind: "switch", request: { plugins: ["acme.base"], on: true } }]);
			assert.deepEqual(answer.kind === "installed" ? answer.switched : answer, {
				kind: "delivered",
				switched: [{ plugin: "acme.base", on: true }],
				sources: [],
				record: null,
			});
		});
	});

	it("an install that didn't go through asks no switch", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls", ["acme.base"], ["acme.base"]);
		base.stagings.set(POLLS, staged);
		base.answer = (changes) => ({
			changes: changes.map(() => ({ source: KEY, label: POLLS, outcome: { kind: "refused", why: "a clash" } })),
			rollout: { kind: "none" },
			restartNeeded: false,
		});
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(preview.kind === "ready");
			const answer = await sources.install({ ticket: preview.ticket, turnOn: [ids.plugin("acme.base")] }, ctx);
			assert.deepEqual(answer, { kind: "refused", why: "a clash" });
			assert.deepEqual(base.asked.changes, []);
		});
	});

	it("add looks up and installs in one call", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			const answer = await sources.add({ source: POLLS, turnOn: [] }, ctx);
			assert.deepEqual(answer.kind === "installed" ? answer.plugins : answer, ["acme.polls"]);
			assert.deepEqual(base.asked.submits, [[{ kind: "add", staged, turnOn: [] }]]);
		});
	});

	/** acme.polls, whose install brings acme.votes along and updates acme.base from 1.0.0 to 1.4.0. */
	function bringing() {
		const asked = stagedSource(POLLS, "1.2.0", "acme.polls", ["acme.votes", "acme.base"]);
		const votes = stagedSource("npm:votes", "2.0.0", "acme.votes", ["acme.polls"]);
		const newer = stagedSource("npm:base", "1.4.0", "acme.base");
		const from = { kind: "npm", name: "base", version: "1.0.0" } as const;
		base.stagings.set(POLLS, asked);
		base.brings.set(POLLS, [
			{ kind: "add", staged: votes },
			{ kind: "update", staged: newer, from },
		]);
		discovery.set({ plugins: [pluginRow("npm-base-aaaaaaaaaaaaa", "acme.base")], problems: [] });
		return { asked, votes, newer, from };
	}

	it("a preview shows what comes with it, and one ticket installs or drops all of it", async () => {
		const { asked, votes, newer, from } = bringing();
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(preview.kind === "ready");
			assert.deepEqual(preview.plugins[0]?.requires, [
				{ name: "acme.votes", state: "added" },
				{ name: "acme.base", state: "updated" },
			]);
			assert.deepEqual(
				preview.with.map(({ source, replaces, plugins }) => [
					source,
					replaces,
					plugins[0]?.name,
					plugins[0]?.requires,
				]),
				[
					["npm:votes", null, "acme.votes", [{ name: "acme.polls", state: "added" }]],
					["npm:base", from, "acme.base", []],
				],
			);
			await sources.cancel({ ticket: preview.ticket }, ctx);
			assert.deepEqual(base.asked.discards, [asked, votes, newer]);
			const again = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(again.kind === "ready");
			const answer = await sources.install({ ticket: again.ticket, turnOn: [] }, ctx);
			assert.ok(answer.kind === "installed", JSON.stringify(answer));
			assert.deepEqual(
				answer.with.map(({ source, plugins }) => [source, plugins]),
				[
					["npm:votes", ["acme.votes"]],
					["npm:base", ["acme.base"]],
				],
			);
			assert.equal(base.asked.submits.length, 1, "one submission");
			assert.deepEqual(base.asked.changes, [], "nothing came off: no switch");
		});
	});

	it("a preview says a plugin its source's update takes away is missing, and what the install notes; its answer notes it too", async () => {
		const { asked, newer, from } = bringing();
		base.stagings.set(POLLS, {
			...asked,
			plugins: asked.plugins.map((each) => ({
				...each,
				requires: [ids.plugin("acme.gone"), ids.plugin("acme.base")],
			})),
		});
		base.brings.set(POLLS, [{ kind: "update", staged: newer, from }]);
		base.notes = ["npm:base no longer holds acme.gone: removed with its update"];
		discovery.set({
			plugins: [
				pluginRow(newer.link, "acme.base"),
				{ ...pluginRow(`${newer.link}/gone`, "acme.gone"), plugin: ids.pluginPath(`${newer.link}/gone`) },
			],
			problems: [],
		});
		await withSources(async (sources, ctx) => {
			const preview = await sources.lookUp({ source: POLLS }, ctx);
			assert.ok(preview.kind === "ready");
			assert.deepEqual(preview.plugins[0]?.requires, [
				{ name: "acme.gone", state: "missing" },
				{ name: "acme.base", state: "updated" },
			]);
			assert.deepEqual(preview.warnings, base.notes);
			// Opus B, ERNDL-2015: an install in one call has no preview to say it.
			const answer = await sources.install({ ticket: preview.ticket, turnOn: [] }, ctx);
			assert.deepEqual(answer.kind === "installed" && answer.notes, base.notes);
		});
	});

	// Astra 8, ERNDL-2015: the staging ran in the object's context, the caller's leaving never reached it.
	it("a caller that leaves ends the staging under way: the lane is free for the next", async () => {
		const entered = Promise.withResolvers<void>();
		mock.method(base.sources, "stageInstall", (request: string, ctx: Context) => {
			if (request !== POLLS) return Promise.resolve({ kind: "refused", why: "next" });
			entered.resolve();
			return new Promise((_resolve, reject) => {
				ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason));
			});
		});
		await withSources(async (sources, ctx) => {
			for (const call of ["lookUp", "add"] as const) {
				const caller = withCancel(ctx);
				const looked =
					call === "add"
						? sources.add({ source: POLLS, turnOn: [] }, caller.context)
						: sources.lookUp({ source: POLLS }, caller.context);
				await entered.promise;
				caller.cancel(new Error("left"));
				await assert.rejects(looked);
				assert.deepEqual(await sources.lookUp({ source: "npm:next" }, ctx), { kind: "refused", why: "next" });
			}
		});
	});

	it("a base from before the restart refuses a lookup, an install and an update, saying to restart", async () => {
		const { stageUpdate: _stageUpdate, ...older } = base.sources;
		base.list([listedSource("npm:old")]);
		w = await reopened(older as SourcesBase["sources"]);
		await withSources(async (sources, ctx) => {
			for (const answer of [
				await sources.lookUp({ source: POLLS }, ctx),
				await sources.add({ source: POLLS, turnOn: [] }, ctx),
			])
				assert.match(answer.kind === "refused" ? answer.why : answer.kind, /still runs the old one: restart it/);
			const updated = await sources.update({ source: "npm:old" as PluginSourceKey }, ctx);
			assert.match(JSON.stringify(updated), /still runs the old one: restart it/);
		});
	});

	it("an install refused as a whole answers its one why", async () => {
		bringing();
		base.answer = (changes) => ({
			changes: changes.map(() => ({
				source: KEY,
				label: POLLS,
				outcome: { kind: "failed", why: "votes: offline" },
			})),
			rollout: { kind: "none" },
			restartNeeded: false,
		});
		await withSources(async (sources, ctx) => {
			assert.deepEqual(await sources.add({ source: POLLS, turnOn: [] }, ctx), {
				kind: "failed",
				why: "votes: offline",
			});
		});
	});

	it("the object's end discards a waiting ticket's copy", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		await withSources((sources, ctx) => sources.lookUp({ source: POLLS }, ctx));
		await w.close(context);
		assert.deepEqual(base.asked.discards, [staged]);
	});
});

describe("removal, update and retry", () => {
	// Astra, ERNDL-1737 5a/5b review (10): the rows came in the base's order, which the ordered member's splices refuse.
	it("lists the rows in their member's order, by key, whatever order the base lists them in", async () => {
		base.list([listedSource("npm:z-last"), listedSource("npm:a-first")]);
		await withSources(async (sources, ctx) => {
			const rows = await eventually(
				() => sources.list({}, ctx),
				(listed) => listed.length === 2,
			);
			assert.deepEqual(
				rows.map((row) => row.source),
				["npm:a-first", "npm:z-last"],
			);
		});
	});

	it("a removal submits the listed revision and names the plugins needing its own", async () => {
		const polls = listedSource(POLLS, { revision: 4 });
		base.list([polls]);
		discovery.set({
			plugins: [pluginRow(polls.repository, "acme.polls"), pluginRow("mine", "ana.mine", ["acme.polls"])],
			problems: [],
		});
		await withSources(async (sources, ctx) => {
			const answer = await sources.removeSource({ source: KEY }, ctx);
			assert.deepEqual(base.asked.submits, [[{ kind: "remove", source: KEY, revision: 4 }]]);
			assert.deepEqual(answer.neededBy, [{ plugin: "ana.mine", requires: "acme.polls" }]);
		});
	});

	// Astra, ERNDL-1737 5a/5b review (7): read after the removal, discovery no longer had the removed plugins.
	it("a removal names who needed its plugins as they were before it, and nobody when it wasn't removed", async () => {
		const polls = listedSource(POLLS);
		base.list([polls]);
		const mine = pluginRow("mine", "ana.mine", ["acme.polls"]);
		discovery.set({ plugins: [pluginRow(polls.repository, "acme.polls"), mine], problems: [] });
		let outcome: "removed" | "refused" = "removed";
		base.answer = (changes) => {
			// The removal's rollout: its plugins gone from discovery before the answer comes back.
			if (outcome === "removed") discovery.set({ plugins: [mine], problems: [] });
			return {
				changes: changes.map(() => ({
					source: KEY,
					label: POLLS,
					outcome: outcome === "removed" ? { kind: "removed" } : { kind: "refused", why: "changed meanwhile" },
				})),
				rollout: outcome === "removed" ? { kind: "applied", record: null } : { kind: "none" },
				restartNeeded: false,
			};
		};
		await withSources(async (sources, ctx) => {
			// Asked first, for the question before the removal.
			assert.deepEqual(await sources.neededBy({ source: KEY }, ctx), [
				{ plugin: "ana.mine", requires: "acme.polls" },
			]);
			const removed = await sources.removeSource({ source: KEY }, ctx);
			assert.deepEqual(removed.neededBy, [{ plugin: "ana.mine", requires: "acme.polls" }]);
			outcome = "refused";
			discovery.set({ plugins: [pluginRow(polls.repository, "acme.polls"), mine], problems: [] });
			const refused = await sources.removeSource({ source: KEY }, ctx);
			assert.deepEqual(refused.neededBy, []);
		});
	});

	it("an update stages exactly what the last check found and submits it", async () => {
		const to = { kind: "npm", name: "@acme/polls", version: "1.3.0" } as const;
		base.list([listedSource(POLLS)]);
		base.checks.set(POLLS, { kind: "available", to, blocked: null });
		const staged = stagedSource(POLLS, "1.3.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			await sources.checkUpdates({}, ctx);
			await sources.update({ source: KEY }, ctx);
			assert.deepEqual(base.asked.stages, [{ request: POLLS, target: to }]);
			assert.deepEqual(base.asked.submits, [[{ kind: "update", staged }]]);
		});
	});

	/** Polls and Votes, listed at 1.0.0, both with an update known; what Polls' brings where a case says so. */
	const twoUpdates = () => {
		const VOTES = "npm:@acme/votes";
		const next = (name: string, version: string) =>
			({ kind: "available", to: { kind: "npm", name, version }, blocked: null }) as const;
		base.list([listedSource(POLLS), listedSource(VOTES)]);
		base.checks.set(POLLS, next("@acme/polls", "1.3.0"));
		base.checks.set(VOTES, next("@acme/votes", "1.1.0"));
		const [polls, votes] = [
			stagedSource(POLLS, "1.3.0", "acme.polls", ["acme.votes"]),
			stagedSource(VOTES, "1.1.0", "acme.votes"),
		];
		base.stagings.set(POLLS, polls);
		base.stagings.set(VOTES, votes);
		return {
			polls,
			votes,
			ink: { kind: "add", staged: stagedSource("npm:@acme/ink", "1.0.0", "acme.ink") } as const,
		};
	};

	it("an update that brings others asks with its preview, which install takes; told yes it does it and says so", async () => {
		const { polls, ink } = twoUpdates();
		base.brings.set(POLLS, [ink]);
		base.notes = ["acme.ink is off by default: turned on with this install"];
		await withSources(async (sources, ctx) => {
			await sources.checkUpdates({}, ctx);
			const asked = await sources.update({ source: KEY }, ctx);
			assert.ok(asked.kind === "asks", JSON.stringify(asked));
			assert.equal(asked.why, "its update also installs acme.ink");
			assert.deepEqual(asked.preview.replaces, { kind: "npm", name: "@acme/polls", version: "1.0.0" });
			assert.deepEqual(
				asked.preview.with.map(({ source, replaces }) => [source, replaces]),
				[["npm:@acme/ink", null]],
			);
			assert.deepEqual(base.asked.submits, [], "nothing without a yes");
			assert.equal((await sources.install({ ticket: asked.preview.ticket, turnOn: [] }, ctx)).kind, "installed");
			const whole = [
				{ kind: "update", staged: polls },
				{ kind: "add", staged: ink.staged, turnOn: [] },
			];
			assert.deepEqual(base.asked.submits, [whole]);
			const done = await sources.update({ source: KEY, yes: true }, ctx);
			assert.ok(done.kind === "updated");
			assert.deepEqual(base.asked.submits, [whole, whole]);
			assert.deepEqual(
				done.changed.sources.map(({ source }) => source),
				[POLLS, "npm:@acme/ink"],
			);
			assert.deepEqual(done.notes, base.notes);
		});
	});

	// Astra, ERNDL-2015 second part (6): a failed update said what it would have removed and turned on.
	it("an update says what it did only once it went through, also one that needed no yes", async () => {
		twoUpdates();
		base.notes = ["acme.needy, which is here, needs acme.polls 3.0.0 or newer: this installs 1.3.0"];
		const applied = base.answer;
		await withSources(async (sources, ctx) => {
			for (const fails of [true, false]) {
				base.answer = (changes) => {
					const answer = applied(changes);
					if (!fails) return answer;
					const outcome = { kind: "failed", why: "npm install failed" } as const;
					return { ...answer, changes: answer.changes.map((each) => ({ ...each, outcome })) };
				};
				const said = await sources.update({ source: KEY }, ctx);
				assert.deepEqual(said.kind === "updated" && said.notes, fails ? [] : base.notes);
			}
		});
	});

	it("updates of every source leave the one that needs a yes, saying why, and keep no copy of it", async () => {
		const { votes, polls, ink } = twoUpdates();
		base.brings.set(POLLS, [ink]);
		await withSources(async (sources, ctx) => {
			await sources.checkUpdates({}, ctx);
			const answer = await sources.update({}, ctx);
			assert.ok(answer.kind === "updated");
			assert.deepEqual(base.asked.submits, [[{ kind: "update", staged: votes }]]);
			assert.deepEqual(answer.changed.sources.find(({ source }) => source === POLLS)?.outcome, {
				kind: "refused",
				why: "its update also installs acme.ink: update it by itself to see all it does",
			});
			assert.deepEqual(base.asked.discards, [polls, ink.staged]);
		});
	});

	it("an update that only takes a plugin away asks too", async () => {
		twoUpdates();
		base.gone = [ids.plugin("acme.extra")];
		await withSources(async (sources, ctx) => {
			const asked = await sources.update({ source: KEY }, ctx);
			assert.equal(asked.kind === "asks" && asked.why, "its update also removes acme.extra");
		});
	});

	// Astra, ERNDL-2015 second part (8): the Install of a missing plugin installed whatever its source held by now.
	it("a lookup for a plugin is refused where the source doesn't hold it, also one that is here already", async () => {
		const polls = stagedSource(POLLS, "1.3.0", "acme.polls");
		base.stagings.set(POLLS, polls);
		const [held, other] = [ids.plugin("acme.polls"), ids.plugin("acme.other")];
		await withSources(async (sources, ctx) => {
			assert.equal((await sources.lookUp({ source: POLLS, holds: held }, ctx)).kind, "ready");
			assert.deepEqual(await sources.lookUp({ source: POLLS, holds: other }, ctx), {
				kind: "refused",
				why: `${POLLS} doesn't hold acme.other`,
			});
			assert.equal(base.asked.discards.at(-1), polls, "nothing of it kept");
			base.list([listedSource(POLLS)]);
			await eventually(
				() => sources.list({}, ctx),
				(rows) => rows.length === 1,
			);
			assert.deepEqual(await sources.lookUp({ source: POLLS, holds: other }, ctx), {
				kind: "refused",
				why: `${POLLS} is a plugin source already, without acme.other: update it`,
			});
		});
	});

	// Opus, ERNDL-1737 5a/5b review (M3): an update of one source with no fresh check result did nothing.
	it("an update of one source with no update known resolves it now: newer submitted, the same discarded, pinned none", async () => {
		base.list([listedSource(POLLS)]);
		const newer = stagedSource(POLLS, "1.3.0", "acme.polls");
		base.stagings.set(POLLS, newer);
		await withSources(async (sources, ctx) => {
			// The last check found nothing; the registry has 1.3.0 since.
			await sources.checkUpdates({}, ctx);
			await sources.update({ source: KEY }, ctx);
			assert.deepEqual(base.asked.stages, [{ request: POLLS, target: undefined }]);
			assert.deepEqual(base.asked.submits, [[{ kind: "update", staged: newer }]]);
			// Resolved to what runs: nothing submitted, its copy discarded.
			const same = stagedSource(POLLS, "1.0.0", "acme.polls");
			base.stagings.set(POLLS, same);
			const answer = await sources.update({ source: KEY }, ctx);
			assert.deepEqual(answer.kind === "updated" && answer.changed.sources, []);
			assert.equal(base.asked.submits.length, 1);
			assert.deepEqual(base.asked.discards, [same]);
			// Pinned: nothing to follow, nothing fetched.
			base.list([listedSource(POLLS, { pinned: true })]);
			await eventually(
				() => sources.list({}, ctx),
				(rows) => rows[0]?.pinned === true,
			);
			await sources.update({ source: KEY }, ctx);
			assert.equal(base.asked.stages.length, 2);
		});
	});

	// Astra, ERNDL-1737 5a/5b review (2): an update waiting in the lane rolled a newer install back to its older target.
	it("an update staged against a newer record than its target was chosen from is refused, its copy discarded", async () => {
		const to = { kind: "npm", name: "@acme/polls", version: "1.3.0" } as const;
		base.list([listedSource(POLLS)]);
		base.checks.set(POLLS, { kind: "available", to, blocked: null });
		// Another change took its turn meanwhile: the staging begins against revision 2.
		const staged = { ...stagedSource(POLLS, "1.3.0", "acme.polls"), against: { generation: undefined, revision: 2 } };
		base.stagings.set(POLLS, staged);
		await withSources(async (sources, ctx) => {
			await sources.checkUpdates({}, ctx);
			const answer = await sources.update({ source: KEY }, ctx);
			assert.equal(answer.kind === "updated" && answer.changed.sources[0]?.outcome.kind, "refused");
			assert.deepEqual([base.asked.submits, base.asked.discards], [[], [staged]]);
		});
	});

	// Astra, ERNDL-1737 5a/5b review (9b): an explicit update of a source whose copy is lost did nothing.
	it("an update of one source running nothing (its copy lost, not recoverable) resolves it now and submits it", async () => {
		// Its exact recovery failed (offline at the start): the live reconcile leaves it to Retry and Update.
		const failed = { kind: "failed", why: "offline", at: ids.epochMs(1), inputs: {} } as never;
		base.list([listedSource(POLLS, { running: null, case: "exact_recovery", state: failed })]);
		const newer = stagedSource(POLLS, "1.3.0", "acme.polls");
		base.stagings.set(POLLS, newer);
		await withSources(async (sources, ctx) => {
			await sources.update({ source: KEY }, ctx);
			assert.deepEqual(base.asked.stages, [{ request: POLLS, target: undefined }]);
			assert.deepEqual(base.asked.submits, [[{ kind: "update", staged: newer }]]);
		});
	});

	// Astra, ERNDL-1737 5a/5b review (9a): after a failed update the row offered a Retry that could never go through; a
	// failed update leaves the source ready now, and its Retry points at Update.
	// Opus, ERNDL-1737 5a/5b review (M1): Retry of a running, current source fetched again and failed for good.
	it("Retry of a ready source running what its list asks fetches nothing and says there is nothing to retry", async () => {
		base.list([listedSource(POLLS)]);
		await withSources(async (sources, ctx) => {
			const answer = await sources.retrySource({ source: KEY }, ctx);
			assert.deepEqual(answer.sources, [
				{
					source: KEY,
					label: POLLS,
					outcome: {
						kind: "refused",
						why: `${POLLS} runs what its list asks: nothing to retry (an update installs a newer version)`,
					},
				},
			]);
			assert.deepEqual([base.asked.stages, base.asked.submits], [[], []]);
		});
	});

	it("Retry follows the source: a stage for a changed one, none for a dropped one", async () => {
		const staged = stagedSource(POLLS, "1.3.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		const tools = "npm:@acme/tools" as PluginSourceKey;
		// Failed: the live reconcile leaves them to Retry.
		const failed = { kind: "failed", why: "offline", at: ids.epochMs(1), inputs: {} } as never;
		base.list([
			listedSource(POLLS, { case: "changed", revision: 2, state: failed }),
			listedSource(tools, { case: "dropped", revision: 3, state: failed }),
		]);
		await withSources(async (sources, ctx) => {
			await sources.retrySource({ source: KEY }, ctx);
			await sources.retrySource({ source: tools }, ctx);
			assert.deepEqual(base.asked.submits, [
				[{ kind: "follow", source: KEY, staged, revision: 2 }],
				[{ kind: "follow", source: tools, staged: undefined, revision: 3 }],
			]);
		});
	});
});

describe("the live reconcile", () => {
	// Astra, ERNDL-1737 5a/5b review (3): a pi.json override dropped offline left the file's copy running.
	it("an unshadowed source follows without a fetch when its approved artifact runs, and without it when the fetch fails", async () => {
		const approved = { kind: "npm", name: "@acme/polls", version: "1.0.0" } as const;
		const fileRan = { kind: "npm", name: "@acme/polls", version: "2.0.0" } as const;
		// The file's copy ran 2.0.0; its approved 1.0.0 can't be fetched (offline: nothing staged in this test).
		base.list([listedSource(POLLS, { case: "unshadowed", wanted: approved, running: fileRan, revision: 3 })]);
		await withSources(async () => {
			await eventually(
				async () => base.asked.submits,
				(submits) => submits.length === 1,
			);
			assert.deepEqual(base.asked.stages, [{ request: POLLS, target: approved }]);
			assert.deepEqual(base.asked.submits[0], [{ kind: "follow", source: KEY, staged: undefined, revision: 3 }]);
			// Approved at the version the file's entry ran: nothing to fetch.
			base.list([listedSource(POLLS, { case: "unshadowed", wanted: approved, running: approved, revision: 4 })]);
			await eventually(
				async () => base.asked.submits,
				(submits) => submits.length === 2,
			);
			assert.equal(base.asked.stages.length, 1);
			assert.deepEqual(base.asked.submits[1], [{ kind: "follow", source: KEY, staged: undefined, revision: 4 }]);
		});
	});

	// Astra, ERNDL-1737 5a/5b review (4): a pi.json generation that came while the older one's attempt ran was never tried.
	it("a source whose request changed while its follow ran gets an attempt at the newer request once it settles", async () => {
		const first = "npm:@acme/polls@heads-absent";
		const second = "npm:@acme/polls@1";
		base.stagings.set(second, { ...stagedSource(POLLS, "1.0.0", "acme.polls"), request: second });
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		const stage = base.sources.stage;
		mock.method(base.sources, "stage", async (...args: Parameters<typeof stage>) => {
			if (args[0] === first) {
				entered.resolve();
				await gate.promise;
			}
			return stage(...args);
		});
		base.list([listedSource(POLLS, { case: "changed", request: first })]);
		// The object held, so its live reconcile runs.
		await withSources(async () => {
			await entered.promise;
			base.list([listedSource(POLLS, { case: "changed", request: second, generation: 2 })]);
			gate.resolve();
			await eventually(
				async () => base.asked.submits,
				(submits) => submits.length === 1,
			);
			assert.deepEqual(
				base.asked.stages.map(({ request }) => request),
				[first, second],
			);
		});
	});

	it("an owner's source that needs work gets one stage and one follow; an admin's, a failed and a pending one none", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		const failed = { kind: "failed", why: "offline", at: ids.epochMs(1), inputs: {} } as never;
		await withSources(async () => {
			base.list([
				listedSource(POLLS, { layer: "file", case: "changed", revision: 0 }),
				listedSource("npm:@acme/admin", { layer: "admin", case: "changed" }),
				listedSource("npm:@acme/failed", { layer: "file", case: "changed", state: failed }),
				listedSource("npm:@acme/pending", { case: "changed", pending: { kind: "install", why: "restart" } }),
			]);
			await eventually(
				() => base.asked.submits,
				(submits) => submits.length === 1,
			);
		});
		assert.deepEqual(base.asked.stages, [{ request: POLLS, target: undefined }]);
		assert.deepEqual(base.asked.submits, [[{ kind: "follow", source: KEY, staged, revision: 0 }]]);
	});
});

describe("the update checks", () => {
	// Astra, ERNDL-1737 5a/5b review (1): a changed request's fallback copy was checked, its offer credited to the new
	// request (an absent branch's update installing HEAD).
	it("ask only sources that follow something, are admitted and run what their request asks; a result shows while it judged the list", async () => {
		const to = { kind: "npm", name: "@acme/polls", version: "1.3.0" } as const;
		base.checks.set(POLLS, { kind: "available", to, blocked: null });
		const polls = listedSource(POLLS);
		base.list([
			polls,
			listedSource("npm:@acme/changed", {
				case: "changed",
				state: { kind: "failed", why: "no branch", at: ids.epochMs(1), inputs: {} } as never,
			}),
			listedSource("npm:@acme/pinned", { pinned: true }),
			listedSource("npm:@acme/refused", { admitted: false }),
			listedSource("npm:@acme/none", { running: null }),
			listedSource("dir:/home/ana/mine", { running: { kind: "dir", path: "/home/ana/mine" } }),
		]);
		await withSources(async (sources, ctx) => {
			const rows = await sources.checkUpdates({}, ctx);
			assert.deepEqual(base.asked.checks, [KEY]);
			assert.deepEqual(rows.find((row) => row.source === KEY)?.update?.result, {
				kind: "available",
				to,
				blocked: null,
			});
			// Updated meanwhile: the result judged another running copy.
			base.list([{ ...polls, running: to, revision: 2 }]);
			await until(sources.available, (count) => count === 0, within("the stale result hidden", ctx));
		});
	});

	it("run once at a start of the server: a store that never ran is due at once", async () => {
		base.list([listedSource(POLLS)]);
		await eventually(
			() => base.asked.checks,
			(checks) => checks.includes(KEY),
		);
	});

	it("their own runs switched off stay off after the store is closed and opened again", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-sources-store-"));
		try {
			const at = join(dir, "store.sqlite");
			let held = await opened(at);
			await held.host.root(
				async (ctx) => (await ctx.get(SourcesObject, {})).setAutomatic({ on: false }, ctx),
				context,
			);
			await held.close(context);
			held = await opened(at);
			try {
				await held.host.root(async (ctx) => {
					const sources = await ctx.get(SourcesObject, {});
					await until(sources.updates, (updates) => !updates.automatic, within("the switch read back", ctx));
					assert.equal(sources.updates.value.automatic, false, "the switch persisted");
				}, context);
			} finally {
				await held.close(context);
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("their own runs can't be switched while pi.json sets them", async () => {
		base.list([], { value: false, setIn: "/home/ana/.config/pi/server/default/pi.json" });
		await withSources(async (sources, ctx) => {
			await assert.rejects(sources.setAutomatic({ on: true }, ctx), /pi\.json sets the update checks/);
		});
	});

	it("the chip counts the sources with an update available", async () => {
		const to = { kind: "npm", name: "@acme/polls", version: "1.3.0" } as const;
		base.checks.set(POLLS, { kind: "available", to, blocked: null });
		base.list([listedSource(POLLS)]);
		const owner = await machineOwner(w, context);
		await w.host.root(
			async (ctx) => {
				const plugins = await ctx.get(ControlPlugins, {});
				await until(plugins.status, (status) => status.kind === "updates", within("the chip's updates", ctx));
				assert.deepEqual(plugins.status.value, { kind: "updates", count: 1 });
			},
			context,
			{ principal: owner },
		);
	});
});

describe("the source commands (pi-roam plugin)", () => {
	/** Command `name` of the control plugin, run with `args` as the socket gives them. */
	async function run(name: string, args?: JsonValue): Promise<unknown> {
		const commands = await w.host.registry(ServerCommands, context);
		const command = commands.value.get(name);
		assert.ok(command !== undefined, name);
		return command.run(context, args);
	}

	it("an install without asking adds the source, answering its lines and whether it failed", async () => {
		const staged = stagedSource(POLLS, "1.2.0", "acme.polls");
		base.stagings.set(POLLS, staged);
		const answer = (await run("plugin-install", {
			kind: "source",
			source: POLLS,
			base: "/home/ana",
			turnOn: [],
		})) as {
			readonly kind: string;
			readonly lines: readonly string[];
			readonly failed: boolean;
		};
		assert.deepEqual(
			[answer.kind, answer.lines, answer.failed],
			["installed", ["installed npm:@acme/polls 1.2.0"], false],
		);
		assert.deepEqual(base.asked.submits, [[{ kind: "add", staged, turnOn: [] }]]);
	});

	it("refuses arguments that aren't the command's, and lists the sources", async () => {
		await assert.rejects(
			run("plugin-remove", { source: 7 }),
			(error) => isChordError(error) && error.code === "invalid",
		);
		base.list([listedSource(POLLS)]);
		await eventually(
			async () => ((await run("plugin-sources")) as { sources: readonly { source: string }[] }).sources,
			(rows) => rows.length === 1 && rows[0]?.source === POLLS,
		);
	});
});
