// The sounds' registry over its versions on a real server: a plugin built with 1.5.0 adds its sounds and reads them all
// beside one built with today's contract, each in the shape it knows. Each has the contract file of its release, as npm
// gave it: an edit of a version released breaks this.
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { Sounds, SoundsV1 } from "../contract.server.ts";
import { Sounds as SoundsThen } from "./releases/1.5.0/contract.server.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const RELEASE = fileURLToPath(new URL("./releases/1.5.0/", import.meta.url));

/** Writes plugin `acme.<name>` to `dir`, which adds `sound`, built with the contract file of the voice in `voice`. */
async function adding(dir: string, name: string, voice: string, sound: string): Promise<string> {
	const folder = join(dir, name);
	await mkdir(join(folder, "voice"), { recursive: true });
	for (const file of ["contract.server.ts", "plugin.ts"]) await cp(join(voice, file), join(folder, "voice", file));
	const files = {
		"plugin.json": JSON.stringify({
			name: `acme.${name}`,
			version: "1.0.0",
			title: name,
			description: "Adds a sound.",
		}),
		"plugin.ts": `import { plugin } from "@earendil-works/pi-roam/v1";\nexport const own = plugin("acme.${name}");\n`,
		"server.ts": [
			'import { defineFacet } from "@earendil-works/pi-roam/v1";',
			'import { Sounds } from "./voice/contract.server.ts";',
			`export default defineFacet((_host, self) => self.contribute(Sounds, [${sound}]));`,
		].join("\n"),
	};
	for (const [file, text] of Object.entries(files)) await writeFile(join(folder, file), text);
	return folder;
}

it("takes an old plugin's sounds and gives an old reader the list it knows", async () => {
	const dir = await mkdtemp(join(tmpdir(), "rc-voice-sounds-"));
	const plugins = [
		ROOT,
		await adding(dir, "bells", RELEASE, '{ name: "bell", url: "/bell.mp3" }'),
		await adding(dir, "gongs", ROOT, '{ name: "gong", url: "/gong.mp3", seconds: 4 }'),
	];
	const t = await testServer({ plugins }, context);
	try {
		const now = (await t.host.registry(Sounds, context)).value;
		assert.deepEqual(now.get("bell"), { name: "bell", url: "/bell.mp3", seconds: 0 });
		assert.deepEqual(now.get("gong"), { name: "gong", url: "/gong.mp3", seconds: 4 });
		for (const Then of [SoundsThen, SoundsV1])
			assert.deepEqual((await t.host.registry(Then, context)).value, [
				{ name: "bell", url: "/bell.mp3" },
				{ name: "gong", url: "/gong.mp3" },
			]);
	} finally {
		await t.close(context);
		await rm(dir, { recursive: true });
	}
});
