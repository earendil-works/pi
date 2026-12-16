// Device policy in the things store, read from a device policy folder of the test's own (`thingsHost`'s `admin`,
// target §4 "Device policy: a kind an admin may restrict"): a thing of a kind the policy lets nobody make gives no
// answer, to server code neither, and answers again once the file relaxes; a kind the policy refuses to make is
// refused to a caller with the policy's reason, and named in `ThingKindsView.policies`; a change of what a thing runs is
// judged against `allow` at once; the report says what applied.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	editor,
	method,
	obj,
	type PersonId,
	plugin,
	type Reference,
	type Source,
	str,
	type ThingId,
	ThingKindsView,
	until,
	viewer,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Gives, ServerRuntime, ThingBlocks, Things, thingServer } from "@earendil-works/p4/v1/server";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose things run something (a URL) and that people may make. */
const Server = testNames.thing("policed-server", {
	version: 1,
	make: { atLeast: editor },
	input: obj({ url: str() }),
	methods: { ping: method(undefined, str()) },
	ticks: { use: { label: label("use"), gives: ["ping"], atLeast: viewer } },
});

/** The server kind's plugin: what a thing runs is its input's URL; `recover` settles nothing (no document). */
const SERVER = {
	name: "p4-test-policed-server",
	facet: defineFacet((host) =>
		thingServer(host, Server, {
			policy: {
				restrict: {
					runs: {
						prepared: obj({ url: str() }),
						prepare: async ({ url }) => ({ url }),
						runsOf: ({ url }) => ({ kind: "url", url }),
						recover: async () => {},
					},
				},
			},
			implement: () => ({ ping: async () => "pong" }),
		}),
	),
};

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const A = { kind: "url", url: "https://a.test/" } as const;

let admin: string;
let w: World;
let store: Reference<typeof ThingsStore>;
let things: Reference<typeof Things>;
let pi: WorkspaceId;

/** Writes the device policy's `pi.json` with `kinds`. */
const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });

beforeEach(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "p4-admin-")));
	w = await world(context, [SERVER], { admin: { folder: admin } });
	store = await w.host.get(ThingsStore, {}, context);
	things = await w.host.get(Things, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(async () => {
	await w.close(context);
	await rm(admin, { recursive: true, force: true });
});

/** A server thing in Pi, its fact settled at `A`. */
async function server(): Promise<ThingId> {
	const thing = await store.make(
		{ kind: Server.name, name: "s", workspace: pi, input: { url: A.url }, by: BY },
		context,
	);
	const { token } = await things.markRuns({ thing }, context);
	await things.settleRuns({ thing, token, current: { kind: "known", runs: A } }, context);
	return thing;
}

/** A person with `role` in Pi. */
async function person(role: "viewer" | "editor"): Promise<PersonId> {
	const id = await store.createPerson({ name: role, madeBy: BY }, context);
	await store.setRole({ workspace: pi, party: { kind: "person", person: id }, role, source: BY, by: BY }, context);
	return id;
}

describe("a blocked thing", () => {
	it("gives no answer, to server code neither, and answers again once the policy relaxes", async () => {
		const thing = await server();
		const ada = await person("viewer");
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ada }) },
			context,
		);
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		const held = w.host.hold(Server.contract, { workspace: pi, thing }, context);
		await until(held.state, (state) => state.kind === "live", within("held as server code", context));
		assert.ok(gives.answers.value[thing] !== undefined);

		await policy({ [Server.name]: { make: "none" } });
		await until(blocks.judged, (j) => j.block?.reason === "noMake", within("blocked by device policy", context));
		assert.equal(blocks.judged.value.block?.by, "admin");
		await until(gives.answers, (answers) => answers[thing] === undefined, within("the answer withdrawn", context));
		await until(held.state, (state) => state.kind !== "live", within("server code's hold denied", context));

		await policy({});
		await until(gives.answers, (answers) => answers[thing] !== undefined, within("answered again", context));
		await until(held.state, (state) => state.kind === "live", within("server code's hold admitted again", context));
		gives.release();
		blocks.release();
		held.release();
	});

	it("is judged against allow as soon as what it runs changes", async () => {
		await policy({ [Server.name]: { allow: [{ url: "https://a.test/" }] } });
		const thing = await server();
		const blocks = await w.host.get(ThingBlocks, { thing, kind: Server.name }, context);
		await until(blocks.judged, (j) => j.block === null, within("allowed at a.test", context));
		const { token } = await things.markRuns({ thing }, context);
		await things.settleRuns(
			{ thing, token, current: { kind: "known", runs: { kind: "url", url: "https://b.test/" } } },
			context,
		);
		await until(blocks.judged, (j) => j.block?.reason === "notAllowed", within("refused at b.test", context));
		blocks.release();
	});
});

describe("a policy change", () => {
	it("re-answers by key only the views that hold the changed kind's things, no view asked whole", async () => {
		const ada = await person("viewer");
		const key = callerKeyOf({ kind: "person", person: ada });
		const area = (name: string) =>
			store.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context);
		const [here, elsewhere] = [await area("here"), await area("elsewhere")];
		const thing = await store.make(
			{ kind: Server.name, name: "s", workspace: here, input: { url: A.url }, by: BY },
			context,
		);
		const gives = await w.host.get(Gives, { workspace: here, callerKey: key }, context);
		// A sibling's view: none of the kind's things comes down to it.
		const other = await w.host.get(Gives, { workspace: elsewhere, callerKey: key }, context);
		await until(gives.answers, (answers) => answers[thing] !== undefined, within("answered", context));
		const [asks, rejudged] = [w.count(thingsPlugin.id("world-asks")), w.count(thingsPlugin.id("world-rejudged"))];
		// An allow that refuses what it runs: no make refusal of the catalog changes.
		await policy({ [Server.name]: { allow: [{ url: "https://elsewhere.test/" }] } });
		await until(gives.answers, (answers) => answers[thing] === undefined, within("the answer withdrawn", context));
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 0, "no view is asked whole for a policy change");
		assert.equal(
			w.count(thingsPlugin.id("world-rejudged")) - rejudged,
			1,
			"only the view holding the kind's thing is re-answered",
		);
		gives.release();
		other.release();
	});
});

describe("a kind the policy refuses to make", () => {
	it("is refused to a caller with the policy's reason, and named in the kinds view", async () => {
		const ed = await person("editor");
		await policy({ [Server.name]: { make: "none" } });
		const view = await w.host.get(ThingKindsView, {}, context);
		await until(
			view.policies,
			(policies) => policies[Server.name] !== undefined,
			within("the kinds view names the refusal", context),
		);
		assert.deepEqual(view.policies.value[Server.name], { key: "policyNoMake", by: "admin" });
		const caller = { kind: "person", person: ed } as const;
		await assert.rejects(
			store.make(
				{ kind: Server.name, name: "x", workspace: pi, input: { url: A.url }, by: caller, caller },
				context,
			),
			(error: Error & { details?: { message?: { key?: string } } }) => {
				assert.equal(
					error.details?.message?.key,
					"policyNoMake",
					"a caller's make is refused with the policy's reason",
				);
				return true;
			},
		);
		view.release();
	});
});

describe("the report", () => {
	it("counts what device policy restricts", async () => {
		await policy({ [Server.name]: { allow: [{ url: "https://a.test/" }, { url: "https://c.test/" }] } });
		const report = await until(
			store.policyReport,
			(r) => r?.kinds.some(({ name }) => name === Server.name) === true,
			within("the report names the kind", context),
		);
		assert.deepEqual(report?.kinds.find(({ name }) => name === Server.name)?.restriction, {
			make: "kind",
			allow: 2,
			deny: 0,
			by: "admin",
		});
		// pi.json's report kept by the reader: the store's entries for the kind, the store's reporter not pending.
		const config = (await w.host.registry(ServerRuntime, context)).value.config;
		const file = (await config.reports(context)).find(({ name }) => name === "pi.json");
		assert.deepEqual(
			file?.entries
				.filter(({ at }) => at === `/kinds/${Server.name}/allow`)
				.map(({ reporter, status }) => [reporter, status]),
			[["pi.things.policy", "applied"]],
			"the reader keeps the store's report",
		);
		assert.ok(!file?.pending.includes("pi.things.policy"));
	});
});
