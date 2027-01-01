// Another plugin asks the running voice how a text is said: after an update of the voice its next call gets the new
// function, though nothing of it was built again or started anew.
import assert from "node:assert/strict";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, method, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** What the plugin that asks serves: a text as it would read it out. */
const Reader = plugin("acme.reader").local("reader", {
	version: 1,
	params: {},
	members: { read: method(obj({ text: str() }), str()) },
});

/** A plugin that asks the voice at each call, with a copy of the registry's name of its own. */
const READER = {
	"plugin.json": JSON.stringify({ name: "acme.reader", version: "1.0.0", title: "Reader", description: "Reads." }),
	"plugin.ts":
		'import { plugin } from "@earendil-works/pi-roam/v1";\nexport const readerPlugin = plugin("acme.reader");\n',
	"server.ts": `
import { defineFacet, method, obj, plugin, str } from "@earendil-works/pi-roam/v1";
import { readerPlugin } from "./plugin.ts";
const VoiceText = plugin("acme.voice").registry("text", { version: 1 });
const members = { read: method(obj({ text: str() }), str()) };
const Reader = readerPlugin.local("reader", { version: 1, params: {}, members });
export default defineFacet((host) => {
	host.serve(Reader, () => ({
		read: async ({ text }, ctx) => {
			const voice = await ctx.registry(VoiceText);
			return voice.value.spoken({ text });
		},
	}));
});
`,
};

it("gives a plugin built before it the running voice's function, at each call", async () => {
	const t = await testServer({}, context);
	try {
		const voice = join(t.userRoot, "voice");
		const reader = join(t.userRoot, "reader");
		const shipped = (path: string) => !["test", "node_modules"].some((folder) => path.startsWith(join(ROOT, folder)));
		await cp(ROOT, voice, { recursive: true, filter: shipped });
		await mkdir(reader);
		for (const [name, text] of Object.entries(READER)) await writeFile(join(reader, name), text);
		await t.apply(context);
		await t.host.root(async (ctx) => {
			const asked = await ctx.get(Reader, {});
			assert.equal(await asked.read({ text: "see https://pi.dev now" }, ctx), "see now");
			// The voice's next release says "link" where an address was.
			await writeFile(
				join(voice, "voice-text.ts"),
				'export const VOICE_TEXT = { spoken: ({ text }) => text.replace(/https?:\\S+/g, "link") };\n',
			);
			await t.apply(context);
			assert.equal(await asked.read({ text: "see https://pi.dev now" }, ctx), "see link now", "the same reference");
		}, context);
	} finally {
		await t.close(context);
	}
});
