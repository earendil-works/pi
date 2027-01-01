// Plugins written for an earlier release work unchanged (`src/plugin-sources/contract-package.ts`): each in
// `plugins-by-release/<release>/`, as its author published it then, built and run by today's Pi Roam. They are never
// edited: one that stops working is a break of ours.

import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, owner, type TestServer, testPlugin, testServer } from "@earendil-works/pi-roam/v1/testing";
import { AtServer, AtWorker } from "./plugins-by-release/1.12.0/everywhere/contract.ts";
import { Needs } from "./plugins-by-release/1.12.0/needs/contract.ts";
import * as OwnFile from "./plugins-by-release/1.12.0/own-file/contract.ts";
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

/** A server with the plugin in folder `name` of `plugins-by-release/` put in its plugin folder and applied. */
async function withPlugin(name: string): Promise<TestServer> {
	const server = await testServer({}, context);
	await installed(name, server.userRoot);
	const { stopped, record } = await server.apply(context);
	assert.equal(stopped, undefined);
	assert.ok(record.steps.every(({ hosts }) => hosts.every((host) => host.kind !== "failed")));
	return server;
}
