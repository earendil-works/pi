// `pi.control.plugins` (`plugins-object.ts`, target §21) on a server host with the things plugin (its
// owner check) and a base view the test drives: the owner holds it and every other caller is refused; each member
// follows the base's value live; a held object attaches to each value once (the lists to theirs only while watched) and
// its release detaches every observer, so nothing runs while nobody holds it; its activation starts the bases' recording; `apply()` is the base's apply path
// and answers the record's number; `supervised` is the base's, and `restart()` restarts a supervised server after its
// answer and is refused on one no supervisor would start again, and on a checkout the server would not start on (the
// base's start check), saying each problem; the chip's status and each plugin's state are served, the lists told row
// by row.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ApplyRecord,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type HostFailures,
	isChordError,
	type P4Principal,
	type PluginMarks,
	until,
} from "@earendil-works/p4/v1";
import { type ApplyResult, type DiscoveryRows, ServerRuntime, type StartCheck } from "@earendil-works/p4/v1/server";
import { ids, owner as machineOwner, person, within } from "@earendil-works/p4/v1/testing";
import { FollowedValue } from "../../../test/followed.ts";
import { type World, world } from "../../../test/things/world.ts";
import { eventually } from "../../../test/until.ts";
import { ControlPlugins } from "../contract.ts";
import controlServer from "../server.ts";

/** A clean record numbered `seq`. */
const recordOf = (seq: number): ApplyRecord => ({
	seq,
	appliedAt: ids.epochMs(seq),
	steps: [],
	stopped: null,
	restartNeeded: [],
	comparison: { kind: "compared" },
});

/**
 * The base's view as the test drives it (a supervised server's when `supervised`, its checkout as `check` says), and
 * what the object asked of it.
 */
function base(supervised = false, check: StartCheck = { kind: "ready" }) {
	const values = {
		marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], set: false, base: [] }),
		discovery: new FollowedValue<DiscoveryRows>({
			plugins: [
				{
					plugin: ids.pluginPath("a"),
					root: "/r",
					rootRequired: false,
					dir: "/r/a",
					facets: ["web"],
					origin: "yours",
					manifest: null,
					warnings: [],
					docs: { readme: false, changelog: false },
					verdict: { kind: "chosen" },
					switch: { kind: "free", on: true, from: "default" },
				},
			],
			problems: [],
		}),
		failures: new FollowedValue<HostFailures[]>([{ host: { kind: "server" }, failed: [] }]),
		lastApply: new FollowedValue<ApplyRecord | null>(null),
	};
	const asked = { recordBases: 0, applies: 0, restarts: 0, checks: 0 };
	const runtime = {
		machine: { user: "ann", hostname: "test" },
		supervised,
		restart: () => void asked.restarts++,
		startCheck: async () => {
			asked.checks++;
			return check;
		},
		plugins: {
			marks: values.marks.attach,
			discovery: values.discovery.attach,
			failures: values.failures.attach,
			lastApply: values.lastApply.attach,
			recordBases: () => void asked.recordBases++,
		},
		apply: async (): Promise<ApplyResult> => {
			asked.applies++;
			const record = recordOf(asked.applies);
			values.lastApply.set(record);
			return { steps: [], stopped: undefined, restartNeeded: [], comparison: { kind: "compared" }, record };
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
let owner: P4Principal;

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

/** Every value's observers, by member. */
function observers(): Record<string, number> {
	return Object.fromEntries(Object.entries(b.values).map(([name, value]) => [name, value.observers]));
}

describe("pi.control.plugins", () => {
	it("is the owner's: every other person, an agent and the server are refused", async () => {
		const leo = await person(w, { name: "Leo" }, context);
		const refused = async (principal: P4Principal) => {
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
				// The lists' values only while a list is watched.
				assert.deepEqual(observers(), { marks: 1, discovery: 0, failures: 1, lastApply: 1 });
				assert.equal(b.asked.recordBases, 1);
				(await ref.plugins.watch(ctx)).start(async () => {});
				(await ref.failing.watch(ctx)).start(async () => {});
				await until(ref.plugins, (list) => list.rows.length === 1, within("the plugins", ctx));
				assert.deepEqual(ref.plugins.value.rows, [
					{ plugin: "a", root: "/r", facets: ["web"], state: { kind: "loaded" } },
				]);
				b.values.marks.set({ dirty: [ids.pluginPath("a")], install: [], set: false, base: ["/p4/src/app.ts"] });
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
				await until(ref.status, (status) => status.kind === "failed", within("the chip's failure", ctx));
				ref.release();
			},
			context,
			{ principal: owner },
		);
		// The object ends with its last holder: no value is followed any more.
		await eventually(observers, (counts) => Object.values(counts).every((n) => n === 0));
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
});
