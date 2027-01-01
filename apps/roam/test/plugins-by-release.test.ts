// Plugins written for an earlier release work unchanged (`src/plugin-sources/contract-package.ts`): each in
// `plugins-by-release/<release>/`, as its author published it then, built and run by today's Pi Roam. They are never
// edited: one that stops working is a break of ours.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until } from "@earendil-works/pi-roam/v1";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	person,
	refused,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testHarness,
	testPlugin,
	testServer,
	thingsStore,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { StopsDoc } from "@earendil-works/pi-roam/v1/worker/sessions";
import { AtServer, AtWorker } from "./plugins-by-release/1.12.0/everywhere/contract.ts";
import { Called, Reached, Stopper } from "./plugins-by-release/1.12.0/helpers/contract.ts";
import { Needs } from "./plugins-by-release/1.12.0/needs/contract.ts";
import * as OwnFile from "./plugins-by-release/1.12.0/own-file/contract.ts";
import { BY } from "./things/kind-server.ts";
import { installed } from "./written-for.ts";

let t: TestServer | undefined;

afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

it("1.12.0: a reader of ControlPlugins version 1 asks for it and is answered in it", async () => {
	t = await withPlugin("1.12.0/needs");
	const client = await t.client(await owner(t, context), context);
	const needs = await client.get(Needs, {}, context);
	assert.equal(await needs.asked({}, context), "1 286afcd283f877f9, 1");
	const { plugins } = (await t.host.registry(ServerRuntime, context)).value;
	const { plugin, root } = plugins.rows().all.find(({ manifest }) => manifest?.name === "acme.needs")!;
	// Version 2 answers `lacking`: version 1's `needs` is made by the control plugin's `accepts`.
	assert.equal(await needs.details({ plugin, root }, context), "acme.nowhere");
	assert.equal(await needs.update({}, context), "0 updated");
	assert.equal(await needs.signIn({}, context), "null");
});

it("1.12.0: a plugin's server and worker ask for the sign-ins and session defaults of version 1", async () => {
	t = await withPlugin("1.12.0/everywhere");
	const client = await t.client(await owner(t, context), context);
	assert.equal(await (await client.get(AtServer, {}, context)).asked({}, context), "SignIns 1: null");
	const session = ids.session("s1");
	const worker = await testPlugin(join(t.userRoot, "everywhere"), { kind: "worker", session }, context);
	try {
		const asked = await worker.host.root(
			async (ctx) => (await ctx.get(AtWorker, { session })).asked({}, ctx),
			context,
		);
		assert.equal(asked, "pi.sessions.defaults 1");
	} finally {
		await worker.close(context);
	}
});

it("1.12.0: a plugin's server and worker read its files through the running Pi's `pluginFile`", async () => {
	t = await withPlugin("1.12.0/own-file");
	const client = await t.client(await owner(t, context), context);
	assert.equal(await (await client.get(OwnFile.AtServer, {}, context)).read({}, context), "a file of the plugin, 1");
	const session = ids.session("s1");
	const worker = await testPlugin(join(t.userRoot, "own-file"), { kind: "worker", session }, context);
	try {
		const read = await worker.host.root(
			async (ctx) => (await ctx.get(OwnFile.AtWorker, { session })).read({}, ctx),
			context,
		);
		assert.equal(read, "a file of the plugin, 1");
	} finally {
		await worker.close(context);
	}
});

it("1.12.0: the helpers a plugin carries in its build ask the running Pi, and say who reaches what", async () => {
	t = await withPlugin("1.12.0/helpers");
	const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-helpers-")));
	try {
		await writeFile(join(dir, "a.txt"), "a");
		const things = await thingsStore(t.host, context);
		const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
		// This device's one thing implements the machine interface.
		const machine = (await until(one.thing, (thing) => thing !== "", within("This device", context))) as MachineId;
		one.release();
		const session = sessionOf(
			await things.makeWorkspace(
				{
					kind: SessionWorkspace.name,
					workspace: things.pi,
					name: "Fix",
					input: { location: { kind: "folder", location: { machine, folder: dir } } },
					by: BY,
				},
				context,
			),
		);
		const inSession = { workspace: session, machine };
		const real = { path: join(dir, "a.txt") };

		// Use reaches every file, Read alone the session's folder, and neither goes without.
		const byOwner = await (await t.client(await owner(t, context), context)).get(Reached, inSession, context);
		assert.equal(await byOwner.real(real, context), `use true ${real.path}`);
		const reader = await person(t, { name: "Rea", in: [] }, context);
		const party = { kind: "person", person: reader.person } as const;
		// Invited to the session alone: sees its machines and uses none.
		await things.setRole({ workspace: session, party, role: "participant", source: BY, by: BY }, context);
		const byReader = await (await t.client(reader, context)).get(Reached, inSession, context);
		assert.equal(await byReader.real(real, context), `read false ${real.path}`);
		await refused(byReader.real({ path: t.dataDir }, context), "forbidden", "outsideFolders");
		const device = { workspace: things.pi, thing: machine, party } as const;
		await things.setRole({ ...device, role: "none", source: BY, by: BY }, context);
		await refused(byReader.real(real, context), "forbidden", "notHere");

		const called = await (await t.client(await owner(t, context), context)).get(
			Called,
			{ session, machine },
			context,
		);
		assert.match(await called.inbox({}, context), /"inbox":"replies"/);
		assert.match(await called.defaults({}, context), /"location","model"/);
		assert.equal(await called.work({}, context), "true");
		assert.equal(await called.folders({ folder: dir }, context), `${dir} true true`);
		assert.equal(await called.device({}, context), "36 the key is [redacted]");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

it("1.12.0: the Stop a plugin's worker carries in its build stops today's run", async () => {
	t = await withPlugin("1.12.0/helpers", { plugins: [TEST_MODEL_PROVIDER] });
	const h = await testHarness(t, { plugins: [join(t.userRoot, "helpers")] }, context);
	try {
		const asked = Promise.withResolvers<void>();
		h.respond([
			(_context, options) => {
				asked.resolve();
				return new Promise((_answer, reject) =>
					options?.signal?.addEventListener("abort", () => reject(new Error("stopped")), { once: true }),
				);
			},
		]);
		const settled = h.ask("run until it is stopped", context);
		await asked.promise;
		const stopped = await h.host.root(
			async (ctx) => (await ctx.get(Stopper, { session: h.session })).stop({}, ctx),
			context,
		);
		assert.equal(stopped, "stopped");
		assert.equal((await settled).status, "unanswered");
		const { durable } = await h.harness(context);
		const main = (await durable.root(context)).id;
		assert.equal((await durable.snapshot(StopsDoc, main, context))?.count, 1, "counted, as a person's Stop is");
	} finally {
		await h.close(context);
	}
});

/** A server with the plugin in folder `name` of `plugins-by-release/` put in its plugin folder and applied. */
async function withPlugin(name: string, options: Parameters<typeof testServer>[0] = {}): Promise<TestServer> {
	const server = await testServer(options, context);
	await installed(name, server.userRoot);
	const { stopped, record } = await server.apply(context);
	assert.equal(stopped, undefined);
	assert.ok(record.steps.every(({ hosts }) => hosts.every((host) => host.kind !== "failed")));
	return server;
}
