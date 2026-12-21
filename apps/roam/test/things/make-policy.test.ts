// The make path under device policy (`make.ts`, target §4 "Device policy"), read from a device policy folder of the
// test's own: a make of a kind whose things run something prepares its input once, is judged at `making`'s boundary
// (nothing prepared for a refused one) and again at its commit (a policy narrowed while `making` ran refuses it), and
// writes what it runs as the thing's fact; a server make's `prepared` (a keeper's placed value) is checked against the
// kind's schema and used instead of `prepare`; a caller may not hand one.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	isChordError,
	method,
	nul,
	obj,
	plugin,
	type Reference,
	type Source,
	str,
	union,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Things, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/**
 * A kind whose things run a URL its input names (prepared: made absolute under `https://`; a keeper's `null`: the
 * kind's own address).
 */
const Server = testNames.thing("made-server", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ host: str() }),
	methods: { ping: method(undefined, str()) },
	ticks: { use: { label: label("use"), gives: ["ping"], atLeast: viewer } },
});

/** What the hooks saw: each `prepare`'s input, each `making`'s prepared value; `gate`: what `making` waits for. */
const SEEN = { prepared: [] as string[], making: [] as unknown[] };
let gate: Promise<void> | undefined;

const SERVER = {
	name: "roam-test-made-server",
	facet: defineFacet((host) =>
		thingServer(host, Server, {
			policy: {
				restrict: {
					runs: {
						prepared: union([obj({ url: str() }), nul()]),
						prepare: async ({ host }) => {
							SEEN.prepared.push(host);
							return { url: `https://${host}/` };
						},
						runsOf: (prepared) => ({ kind: "url", url: prepared?.url ?? OWN_URL }),
						recover: async () => {},
					},
				},
			},
			making: async ({ prepared }) => {
				SEEN.making.push(prepared);
				await gate;
			},
			implement: () => ({ ping: async () => "pong" }),
		}),
	),
};

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** What a thing made with a `null` prepared value runs. */
const OWN_URL = "https://own.test/";

let admin: string;
let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

/** Writes the device policy's `pi.json` with `kinds`. */
const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });

/** Device policy installed with `kinds`: written, then waited for in the report (the store's next install). */
async function installed(kinds: Record<string, object>): Promise<void> {
	const before = store.policyReport.value?.generation ?? 0;
	await policy(kinds);
	await until(store.policyReport, (r) => r !== null && r.generation > before, within("the policy installed", context));
}

/** A server make of a server thing at `host`. */
const make = (host: string, more: { readonly prepared?: { readonly url: string } | null } = {}) =>
	store.make({ kind: Server.name, name: host, workspace: pi, input: { host }, by: BY, ...more }, context);

beforeEach(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	w = await world(context, [SERVER], { admin: { folder: admin } });
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	SEEN.prepared.length = 0;
	SEEN.making.length = 0;
	gate = undefined;
});

afterEach(async () => {
	await w.close(context);
	await rm(admin, { recursive: true, force: true });
});

/** Whether `error` is device policy's refusal `key`. */
const refusedBy = (key: string) => (error: unknown) =>
	isChordError(error, "forbidden") &&
	(error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key === key;

describe("a make under device policy", () => {
	it("prepares its input once, hands it to making and writes what it runs as the thing's fact", async () => {
		const thing = await make("a.test");
		assert.deepEqual(SEEN.prepared, ["a.test"]);
		assert.deepEqual(SEEN.making, [{ url: "https://a.test/" }]);
		assert.deepEqual(await things.judgedRow({ thing }, context), {
			thing,
			runsState: 1,
			runs: { kind: "url", url: "https://a.test/" },
			keptBy: "",
			keptFile: "",
		});
	});

	it("is refused before making for what device policy denies, nothing prepared", async () => {
		await installed({ [Server.name]: { deny: [{ url: "https://evil.test/" }] } });
		await assert.rejects(make("evil.test"), refusedBy("policyNotAllowed"), "a denied make is refused before making");
		assert.deepEqual(SEEN.making, [], "making never ran");
		await make("good.test");
	});

	it("is refused at its commit when the policy narrowed while making ran", async () => {
		await installed({ [Server.name]: { allow: [{ url: "https://a.test/" }] } });
		let release!: () => void;
		gate = new Promise((resolve) => {
			release = resolve;
		});
		const made = make("a.test");
		// No watchable says a hook started: polled.
		await eventually(
			() => SEEN.making.length,
			(n) => n === 1,
		);
		await installed({ [Server.name]: { allow: [{ url: "https://b.test/" }] } });
		release();
		await assert.rejects(made, refusedBy("policyNotAllowed"), "the commit judges by the policy at its turn");
	});

	it("takes a keeper's prepared value, checked by the kind's schema, instead of preparing", async () => {
		const thing = await make("ignored.test", { prepared: { url: "https://placed.test/" } });
		assert.deepEqual(SEEN.prepared, [], "no second placement");
		assert.deepEqual(SEEN.making, [{ url: "https://placed.test/" }]);
		assert.deepEqual((await things.judgedRow({ thing }, context))?.runs, {
			kind: "url",
			url: "https://placed.test/",
		});
		// A JSON `null` the kind's schema allows is a value too: taken as it is, not prepared.
		const own = await make("ignored-too.test", { prepared: null });
		assert.deepEqual(SEEN.prepared, [], "nothing prepared for null");
		assert.deepEqual((await things.judgedRow({ thing: own }, context))?.runs, { kind: "url", url: OWN_URL });
		await assert.rejects(
			store.make(
				{ kind: Server.name, name: "x", workspace: pi, input: { host: "x" }, by: BY, prepared: { address: 1 } },
				context,
			),
			{ code: "invalid" },
		);
		const caller = { kind: "person", person: ids.person("p") } as const;
		await assert.rejects(
			store.make(
				{
					kind: Server.name,
					name: "x",
					workspace: pi,
					input: { host: "x" },
					by: caller,
					caller,
					prepared: { url: "https://x/" },
				},
				context,
			),
			{ code: "invalid" },
			"a caller hands no prepared value",
		);
	});
});
