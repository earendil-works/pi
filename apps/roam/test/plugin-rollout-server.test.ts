// `PluginRollout` (`src/plugin-rollout-server.ts`) on Pi Roam's real server, as a signed-in person's page reads it:
// settled but while a change of what runs is under way (from its turn to its end: `plugin-changes.test.ts`), and current
// but while a plugin's code on disk isn't what runs; nobody but a person reads it.

import assert from "node:assert/strict";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, isChordError, type PluginName, until } from "@earendil-works/pi-roam/v1";
import { owner, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PluginRollout } from "../src/plugin-rollout.ts";
import { onlyBuiltIns, written } from "./support.ts";

const VOICE = "acme.voice" as PluginName;
const SERVER = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

let server: TestServer;

beforeEach(async () => {
	server = await testServer({ leaveOut: onlyBuiltIns(), bases: "installed" }, context);
	await voice("1.0.0", SERVER);
	await server.apply(context);
});
afterEach(() => server.close(context));

/** Writes the voice at `version`, its server's code `text`. */
async function voice(version: string, text: string): Promise<void> {
	const manifest = { name: VOICE, version, title: "Voice", description: "Speaks." };
	await written(join(server.userRoot, "voice", "plugin.json"), JSON.stringify(manifest));
	await written(join(server.userRoot, "voice", "server.ts"), text);
}

describe("what the pages ask of what runs", () => {
	// Opus: a new version whose server code fails to start was told "update it".
	it("is settled, but not current, while a plugin's new code did not start, and both once it does", async () => {
		const ann = await owner(server, context);
		await (await server.client(ann, context)).root(async (ctx) => {
			const { settled, current } = await ctx.get(PluginRollout, {});
			await until(current, (now) => now, within("current at first", ctx));
			await voice("2.0.0", 'throw new Error("voice: broken");\n');
			await server.apply(context);
			await until(current, (now) => !now, within("its code not what runs", ctx));
			await until(settled, (now) => now, within("nothing under way", ctx));
			assert.equal(current.value, false, "the apply is over");
			await voice("2.0.0", SERVER);
			await server.apply(context);
			await until(current, (now) => now, within("current again", ctx));
		}, context);
	});

	it("is a person's alone to read", async () => {
		const reads = server.host.root((ctx) => ctx.get(PluginRollout, {}, { readyTimeout: 2_000 }), context);
		await assert.rejects(reads, (error: unknown) => isChordError(error, "forbidden"));
	});
});
