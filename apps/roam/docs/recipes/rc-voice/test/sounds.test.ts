// The sounds' registry over its versions on a real server: a plugin built against version 1 adds its sounds and reads
// them all beside one built against version 2, each in the shape it knows.
import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { Sounds, SoundsV1 } from "../contract.server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** A plugin that adds one sound to version `version` of the registry, its own copy of the token. */
function adding(name: string, version: number, sound: string): Readonly<Record<string, string>> {
	return {
		"plugin.json": JSON.stringify({ name, version: "1.0.0", title: name, description: "Adds a sound." }),
		"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\nexport const own = plugin("${name}");\n`,
		"server.ts": [
			'import { defineFacet, plugin } from "@earendil-works/pi-roam/v1";',
			`const Sounds = plugin("acme.voice").registry("sounds", { version: ${version} });`,
			`export default defineFacet((_host, self) => self.contribute(Sounds, [${sound}]));`,
		].join("\n"),
	};
}

it("takes an old plugin's sounds and gives an old reader the list it knows", async () => {
	const dir = await mkdtemp(join(tmpdir(), "rc-voice-sounds-"));
	const plugins: string[] = [ROOT];
	for (const [folder, files] of Object.entries({
		bells: adding("acme.bells", 1, '{ name: "bell", url: "/bell.mp3" }'),
		gongs: adding("acme.gongs", 2, '{ name: "gong", url: "/gong.mp3", seconds: 4 }'),
	})) {
		await mkdir(join(dir, folder));
		for (const [name, text] of Object.entries(files)) await writeFile(join(dir, folder, name), text);
		plugins.push(join(dir, folder));
	}
	const t = await testServer({ plugins }, context);
	try {
		const now = (await t.host.registry(Sounds, context)).value;
		assert.deepEqual(now.get("bell"), { name: "bell", url: "/bell.mp3", seconds: 0 });
		assert.deepEqual(now.get("gong"), { name: "gong", url: "/gong.mp3", seconds: 4 });
		const then = (await t.host.registry(SoundsV1, context)).value;
		assert.deepEqual(then, [
			{ name: "bell", url: "/bell.mp3" },
			{ name: "gong", url: "/gong.mp3" },
		]);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true });
	}
});
