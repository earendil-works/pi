// The voice's contract over its releases on a real server: callers built against each version work with the newest
// server, and one built against version 1 goes on working while the plugin is updated under it. The older release is
// whole in `releases/`, as it was tagged.
import assert from "node:assert/strict";
import { cp, rm } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { VoiceV1, VoiceV2, VoiceV3 } from "../contract.ts";
import { VoiceV1 as VoiceV1Then } from "./releases/1.5.0/contract.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RELEASE = fileURLToPath(new URL("./releases/1.5.0/", import.meta.url));

/** Whether a file of the plugin's folder is one a person installs: not the tests, nor what npm put there. */
const shipped = (path: string) => !["test", "node_modules"].some((folder) => path.startsWith(join(ROOT, folder)));

it("serves every version it released", async () => {
	const t = await testServer({ plugins: [ROOT] }, context);
	try {
		await t.host.root(async (ctx) => {
			const [v1, v2, v3] = [await ctx.get(VoiceV1, {}), await ctx.get(VoiceV2, {}), await ctx.get(VoiceV3, {})];
			assert.deepEqual(await v1.speak({ text: "good morning" }, ctx), { seconds: 2 });
			assert.deepEqual(await v2.speakAll({ lines: [{ text: "one" }, { text: "two" }] }, ctx), { seconds: 2 });
			assert.deepEqual(await v2.speak({ text: "hi", voice: "low" }, ctx), { seconds: 1 });
			// One state, as each version reads it.
			await until(v3.last, ({ voice }) => voice === "low", within("version 3's last line", ctx));
			await until(v1.last, (text) => text === "hi", within("version 1's last text", ctx));
		}, context);
	} finally {
		await t.close(context);
	}
});

it("goes on serving a caller of version 1 while it is updated under it", async () => {
	const t = await testServer({}, context);
	try {
		// Installed as 1.5.0 was, then updated as a person does: its files replaced, one apply.
		const installed = join(t.userRoot, "voice");
		await cp(RELEASE, installed, { recursive: true });
		await t.apply(context);
		await t.host.root(async (ctx) => {
			const voice = await ctx.get(VoiceV1Then, {});
			assert.deepEqual(await voice.speak({ text: "good morning" }, ctx), { seconds: 2 });
			await rm(installed, { recursive: true });
			await cp(ROOT, installed, { recursive: true, filter: shipped });
			const { stopped, record } = await t.apply(context);
			assert.equal(stopped, undefined);
			assert.ok(record.steps.every(({ hosts }) => hosts.every((host) => host.kind !== "failed")));
			assert.deepEqual(await voice.speak({ text: "still here" }, ctx), { seconds: 2 }, "the same reference");
			await until(voice.last, (text) => text === "still here", within("its last text", ctx));
			assert.deepEqual(await (await ctx.get(VoiceV3, {})).speakAll({ lines: [{ text: "new" }] }, ctx), {
				seconds: 1,
			});
		}, context);
	} finally {
		await t.close(context);
	}
});
