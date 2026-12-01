// `control.plugins` (`plugins-object.ts`, target §21) on a server host with the things plugin (its owner check) and a
// base view the test drives: the owner holds it and every other caller is refused; each member follows the base's
// value live; a held object attaches to each value once and its release detaches every observer, so nothing runs while
// nobody holds it; its activation starts the bases' recording; `apply()` is the base's apply path and answers the
// record's number.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type ApplyRecord,
	ControlPlugins,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type HostFailures,
	isChordError,
	type P4Principal,
	type PluginMarks,
	until,
} from "@earendil-works/p4/v1";
import { type ApplyResult, type DiscoveryRows, ServerRuntime } from "@earendil-works/p4/v1/server";
import { FollowedValue } from "../../../src/followed-value.ts";
import { eventually, within } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import type { Source } from "../../things/contract.ts";
import { type World, world } from "../../things/test/world.ts";
import controlServer from "../server.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

/** A clean record numbered `seq`. */
const recordOf = (seq: number): ApplyRecord => ({
	seq,
	at: seq,
	steps: [],
	stopped: null,
	restartNeeded: [],
	comparison: { kind: "compared" },
});

/** The base's view as the test drives it, and what the object asked of the base. */
function base() {
	const values = {
		marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], set: false, base: [] }),
		discovery: new FollowedValue<DiscoveryRows>({
			plugins: [{ plugin: "a", root: "/r", facets: ["web"] }],
			problems: [],
		}),
		failedAtStart: new FollowedValue<HostFailures[]>([{ host: "server", failed: [] }]),
		lastApply: new FollowedValue<ApplyRecord | null>(null),
	};
	const asked = { recordBases: 0, applies: 0 };
	const runtime = {
		machine: { user: "ann", hostname: "test" },
		plugins: {
			marks: values.marks.attach,
			discovery: values.discovery.attach,
			failedAtStart: values.failedAtStart.attach,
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
		// The parts of the base's runtime the things plugin and `control.plugins` read.
		host.serve(ServerRuntime, { compose: () => runtime as unknown as ServerRuntime }),
	);
	return { values, asked, facet };
}

let w: World;
let b: ReturnType<typeof base>;
let owner: P4Principal;

beforeEach(async () => {
	b = base();
	w = await world(context, [
		{ name: "p4.server", facet: b.facet },
		{ name: "@earendil-works/p4-control", facet: controlServer },
	]);
	const store = await w.host.get(ThingsStore, {}, context);
	const { person, name } = await store.machineOwner({}, context);
	owner = { kind: "person", id: person, name };
});

afterEach(() => w.close(context));

/** Every value's observers, by member. */
function observers(): Record<string, number> {
	return Object.fromEntries(Object.entries(b.values).map(([name, value]) => [name, value.observers]));
}

describe("control.plugins", () => {
	it("is the owner's: every other person, an agent and the server are refused", async () => {
		const store = await w.host.get(ThingsStore, {}, context);
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		const refused = async (principal: P4Principal) => {
			await assert.rejects(
				w.host.root((ctx) => ctx.get(ControlPlugins, {}, { readyTimeout: 500 }), context, { principal }),
				(error) => isChordError(error) && error.code === "forbidden",
			);
		};
		await refused({ kind: "person", id: leo, name: "Leo" });
		await refused({ kind: "worker", session: "s1" });
		await refused({ kind: "server" });
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				assert.deepEqual(ref.failedAtStart.value, [{ host: "server", failed: [] }]);
			},
			context,
			{ principal: owner },
		);
	});

	it("follows each base value live, starts the bases' recording, and detaches everything at its release", async () => {
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(ControlPlugins, {});
				assert.deepEqual(observers(), { marks: 1, discovery: 1, failedAtStart: 1, lastApply: 1 });
				assert.equal(b.asked.recordBases, 1);
				(await ref.plugins.watch(ctx)).start(async () => {});
				assert.deepEqual(ref.plugins.value, [{ plugin: "a", root: "/r", facets: ["web"] }]);
				b.values.marks.set({ dirty: ["a"], install: [], set: false, base: ["/p4/src/app.ts"] });
				await until(ref.marks, (marks) => marks.dirty.includes("a"), within("the marks", ctx));
				assert.deepEqual(ref.marks.value.base, ["/p4/src/app.ts"]);
				b.values.failedAtStart.set([{ host: "server", failed: [{ plugin: "a", lines: ["a: broken"] }] }]);
				await until(ref.failedAtStart, (hosts) => hosts[0]?.failed.length === 1, within("the failures", ctx));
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
});
