// The base's plugin sources (`src/plugin-sources/plugin-sources.ts`, `SourcesBase`) on a stand-in binding over a real
// server's store and `pi.json`: what a test can't reach through a running server's own sources, such as a staging that
// waits inside its fetch while the startup commit and its sweep run. Each case its own server and folders.

import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import type { TestServer } from "@earendil-works/p4/v1/testing";
import { KINDS } from "../../src/app.ts";
import { SourcesBase, type SourcesOptions } from "../../src/plugin-sources/plugin-sources.ts";
import { PluginStateStore } from "../../src/selection-store.ts";
import { folders, serveSources } from "./sources-server.ts";

const { temp, clean } = folders();
after(clean);

let t: TestServer | undefined;
afterEach(async () => {
	await t?.close(context);
	t = undefined;
});

/**
 * A `SourcesBase` of its own (its root and copies in a new folder) over a new server's store and `pi.json`, prepared
 * and bound: its changes publish at once (no queue, no rollout). `options` change any of its options.
 */
async function standIn(options: Partial<SourcesOptions> = {}) {
	const { server } = await serveSources();
	t = server;
	const config = (await server.host.registry(ServerRuntime, context)).value.config;
	const store = await server.host.get(PluginStateStore, {}, context);
	const base = await temp();
	const sources = new SourcesBase({
		config,
		home: base,
		root: join(base, "links"),
		copies: join(base, "copies"),
		version: "1.0.0",
		kinds: Object.keys(KINDS),
		hostPackages: new Set(),
		npm: undefined,
		policy: { admin: [], admits: () => true },
		roots: [],
		piFile: join(server.dataDir, "pi.json"),
		log: () => {},
		...options,
	});
	await sources.prepare({ switches: new Map(), sources: [], records: [] }, config.piConfig, context);
	await sources.bind(
		{
			store,
			change: async (change, ctx) => {
				const { outcomes } = await change.publish(ctx);
				return { kind: "delivered", sources: [...outcomes], switched: [], record: null };
			},
			runningNames: async () => new Set(),
			plugins: () => [],
			candidates: () => [],
			installMarks: () => [],
		},
		context,
	);
	return { server, sources, base, config, store };
}

describe("the sweep and staging", () => {
	it("a copy is kept from the start's sweep from the moment its folder is made", async () => {
		const scripts = await temp();
		const fetching = join(scripts, "fetching");
		const resume = join(scripts, "resume");
		// A stand-in npm whose pack says it began, then fails once the test lets it.
		const packer = join(scripts, "npm.mjs");
		await writeFile(
			packer,
			[
				'import { existsSync, writeFileSync } from "node:fs";',
				`writeFileSync(${JSON.stringify(fetching)}, "");`,
				`const wait = setInterval(() => { if (existsSync(${JSON.stringify(resume)})) { clearInterval(wait); process.exit(1); } }, 10);`,
			].join("\n"),
		);
		const { sources, base } = await standIn({ npm: [process.execPath, packer] });
		const work = sources.stage("npm:acme@1.2.3", undefined, context);
		try {
			while ((await readFile(fetching).catch(() => undefined)) === undefined)
				await new Promise((resolve) => setImmediate(resolve));
			const copies = await readdir(join(base, "copies"));
			assert.equal(copies.length, 1);
			await sources.startupChange().publish(context);
			assert.deepEqual(await readdir(join(base, "copies")), copies);
		} finally {
			await writeFile(resume, "");
			await work;
		}
		assert.deepEqual(await readdir(join(base, "copies")), [], "the failed staging removed its copy");
	});
});
