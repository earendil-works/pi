// `pi-roam plugin check --published` (`src/plugin-kit/published-check.ts`): a voice plugin as it was published, its
// repository now, and what its author is told of each change. A change made the right way passes; one that breaks a
// plugin built with the published version is an error saying what was, what is, whom it hits and what to do. Nothing of
// the published version reaches this computer.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { checkPublished } from "../src/plugin-kit/published-check.ts";

/** This checkout's `apps/roam`, and where its packages are installed. */
const APP = fileURLToPath(new URL("..", import.meta.url));
const INSTALLED = join(APP, "..", "..", "node_modules");

/** The plugin as 1.0.0 was published, by file. */
const PUBLISHED: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({
		name: "@acme/voice",
		version: "1.0.0",
		type: "module",
		exports: {
			"./contract": "./contract.ts",
			"./contract.server": "./contract.server.ts",
			"./contract.web": "./contract.web.ts",
		},
	}),
	"plugin.json": JSON.stringify({ name: "acme.voice", version: "1.0.0", title: "Voice", description: "Speaks." }),
	"contract.ts": `import { int, method, obj, plugin, Server, str } from "@earendil-works/pi-roam/v1";
export const voicePlugin = plugin("acme.voice");
export const Line = obj({ text: str() });
export const Voice = voicePlugin.remote("voice", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	state: { last: str() },
	methods: { speak: method(obj({ text: str({ max: 200 }) }), int()) },
});
export const loud = (text: string): string => text.toUpperCase();
`,
	"contract.server.ts": `import { voicePlugin } from "./contract.ts";
export type Sound = { readonly name: string; readonly url: string };
export const Sounds = voicePlugin.registry<readonly Sound[], ReadonlyMap<string, Sound>>("sounds", { version: 1 });
`,
	"contract.web.ts": `import { plugin } from "@earendil-works/pi-roam/v1/web";
export const VoiceBadge = plugin("acme.voice").component<{ readonly name: string }>("badge");
`,
	"server.ts": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Sounds } from "./contract.server.ts";
import { Voice } from "./contract.ts";
export default defineFacet((host) => {
	host.serve(Sounds, { compose: (table) => new Map(table.flatMap(({ value }) => value.map((sound) => [sound.name, sound]))) });
	host.serve(Voice, (_params, _principal, self) => ({ last: self.writable(""), speak: async ({ text }) => text.length }));
});
`,
};

/** A folder of the published plugin and one of its repository, both finding what an author has installed. */
let installed: string;
before(async () => {
	installed = await realpath(await mkdtemp(join(tmpdir(), "published-check-")));
	await mkdir(join(installed, "node_modules", "@earendil-works"), { recursive: true });
	await symlink(APP, join(installed, "node_modules", "@earendil-works", "pi-roam"), "dir");
	for (const name of ["typescript", "@types"])
		await symlink(join(INSTALLED, name), join(installed, "node_modules", name), "dir");
});

/** What the author of `now`, the published plugin with these files changed, is told. */
async function told(
	t: { after: (fn: () => Promise<void>) => void },
	now: Readonly<Record<string, string>>,
	was: Readonly<Record<string, string>> = {},
): Promise<string[]> {
	const scratch = await mkdtemp(join(installed, "case-"));
	t.after(() => rm(scratch, { recursive: true, force: true }));
	const write = async (folder: string, files: Readonly<Record<string, string>>) => {
		for (const [path, text] of Object.entries(files)) {
			await mkdir(dirname(join(scratch, folder, path)), { recursive: true });
			await writeFile(join(scratch, folder, path), text);
		}
		return join(scratch, folder);
	};
	// Its own `package.json` is what TypeScript and the check resolve from.
	const dir = await write("was", { ...PUBLISHED, ...was });
	const { findings } = await checkPublished(await write("now", { ...PUBLISHED, ...now }), context, async () => ({
		kind: "found",
		version: "1.0.0",
		from: "1.0.0 on npm",
		dir,
	}));
	return findings.map(({ level, path, text }) => `${level} ${path}: ${text}`);
}

/** The published file `name` with `from` replaced. */
function changed(name: string, from: string, to: string): Record<string, string> {
	const text = PUBLISHED[name]!;
	assert.ok(text.includes(from), from);
	return { [name]: text.replace(from, to) };
}

describe("the contracts of a published plugin", () => {
	it("pass unchanged, and with optional members more", async (t) => {
		assert.deepEqual(await told(t, {}), []);
		assert.deepEqual(
			await told(t, {
				...changed(
					"contract.server.ts",
					"readonly url: string }",
					"readonly url: string; readonly loops?: boolean }",
				),
				...changed(
					"contract.web.ts",
					"readonly name: string }",
					"readonly name: string; readonly small?: boolean }",
				),
			}),
			[],
		);
	});

	it("a registry's entry changed at its version is caught, which nothing at run time would say", async (t) => {
		const [found, ...more] = await told(
			t,
			changed("contract.server.ts", "readonly url: string", "readonly address: string"),
		);
		assert.match(
			found!,
			/^error contract\.server\.ts: Sound\.url is gone \(a plugin gives it\)\. Plugins built with 1\.0\.0 break by it as soon as this version is installed\. Instead: keep the old shape beside the new one .*`accepts: \{ 1: \{ contribution, value \} \}`/,
		);
		assert.ok(
			more.some((text) => text.includes("Sound.address is new and required (a plugin gives it)")),
			more.join("\n"),
		);
	});

	it("a contract edited at its version says what was and what is", async (t) => {
		const [found, ...more] = await told(t, changed("contract.ts", "max: 200", "max: 100"));
		assert.match(
			found!,
			/^error contract\.ts: acme\.voice\.voice v1: changed in place; speak took \{ text: string \(max 200\) \}, now \{ text: string \(max 100\) \}\. Plugins built with 1\.0\.0 break .*evolve\(V1/,
		);
		assert.deepEqual(more, []);
	});

	/** Version 2 of the contract and of the registry, their older ones kept; `contract` and `registry`: their `accepts`. */
	const next = (contract: string, registry: string) => ({
		"contract.ts": `${PUBLISHED["contract.ts"]!.replace("export const Voice =", "export const VoiceV1 =").replace("int, method", "evolve, int, method")}
export const Voice = evolve(VoiceV1, (e) => e.addMethod("stop", obj({}), int()));
`,
		"contract.server.ts": `import { voicePlugin } from "./contract.ts";
export type SoundV1 = { readonly name: string; readonly url: string };
export type Sound = SoundV1 & { readonly seconds: number };
export const Sounds = voicePlugin.registry<readonly Sound[], ReadonlyMap<string, Sound>>("sounds", { version: 2 });
`,
		"server.ts": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Sounds, type SoundV1 } from "./contract.server.ts";
import { Voice } from "./contract.ts";
export default defineFacet((host) => {
	host.serve(Sounds, {
		compose: (table) => new Map(table.flatMap(({ value }) => value.map((sound) => [sound.name, sound]))),
		${registry}
	});
	host.serve(
		Voice,
		(_params, _principal, self) => ({ last: self.writable(""), speak: async ({ text }) => text.length, stop: async () => 0 }),
		${contract}
	);
});
`,
	});
	const MAPPED =
		"accepts: { 1: { contribution: (old: readonly SoundV1[]) => old.map((sound) => ({ ...sound, seconds: 0 })), value: (now) => now } },";

	it("pass at their next version, which takes the one before", async (t) => {
		assert.deepEqual(await told(t, next("{ accepts: { 1: {} } },", MAPPED)), []);
	});

	it("at a next version that leaves the one before out of accepts are an error", async (t) => {
		const found = await told(t, next("", ""));
		assert.equal(found.length, 2, found.join("\n"));
		assert.match(
			found[0]!,
			/^error contract\.ts: acme\.voice\.voice v1: no longer served\. Plugins built with 1\.0\.0 break .*name the version in `accepts`/,
		);
		assert.match(
			found[1]!,
			/^error contract\.server\.ts: acme\.voice\.sounds v1: no longer served\..*accepts: \{ 1: \{ contribution, value \} \}/,
		);
		// Half of a registry's mapping serves half of those built with it.
		const half = await told(t, next("{ accepts: { 1: {} } },", "accepts: { 1: { value: (now) => now } },"));
		assert.deepEqual(half.length, 1, half.join("\n"));
	});

	it("served by a call the check can't read are a warning", async (t) => {
		const files = next("accepting,", MAPPED);
		const server = files["server.ts"].replace(
			"export default",
			"const accepting: { accepts: Record<number, {}> } = { accepts: { 1: {} } };\nexport default",
		);
		const [found, ...more] = await told(t, { ...files, "server.ts": server });
		assert.match(
			found!,
			/^warning contract\.ts: acme\.voice\.voice v1: no longer served\. .*unless it is served where this check didn't find it/,
		);
		assert.deepEqual(more, []);
	});
});

describe("what else a published plugin's contract files export", () => {
	it("a component's prop that is required now is an error", async (t) => {
		const found = await told(
			t,
			changed("contract.web.ts", "readonly name: string }", "readonly name: string; readonly size: number }"),
		);
		assert.deepEqual(found.length, 1, found.join("\n"));
		assert.match(
			found[0]!,
			/^error contract\.web\.ts: acme\.voice\.badge\.size is new and required \(a plugin gives it\)\..*a component has no versions/,
		);
	});

	it("a schema that changed is an error also by an optional field: somebody's table has it", async (t) => {
		const found = await told(t, {
			"contract.ts": PUBLISHED["contract.ts"]!.replace(
				"Line = obj({ text: str() })",
				"Line = obj({ text: str(), voice: opt(str()) })",
			).replace("method, obj", "method, obj, opt"),
		});
		assert.deepEqual(found.length, 1, found.join("\n"));
		assert.match(
			found[0]!,
			/^error contract\.ts: Line: another schema; it was \{ text: string \}, is \{ text: string; voice\?: string \}\. A plugin built with 1\.0\.0 that keeps it in a table can't open that table/,
		);
	});

	it("a function that changed or went is a warning: who has the old one keeps it", async (t) => {
		const [other] = await told(
			t,
			changed("contract.ts", "loud = (text: string)", "loud = (text: string, twice: boolean)"),
		);
		assert.match(
			other!,
			/^warning contract\.ts: loud takes an argument 2 now\. Plugins built with 1\.0\.0 keep their copy; whoever builds/,
		);
		const [gone] = await told(t, changed("contract.ts", "export const loud", "const loud"));
		assert.match(gone!, /^warning contract\.ts: loud: gone\. .*CHANGELOG\.md what to write instead/);
	});

	it("a break the changelog names under this version's Breaking Changes is decided: a warning", async (t) => {
		const gone = {
			"contract.server.ts": "export {};\n",
			"server.ts": PUBLISHED["server.ts"]!.replace(/^.*Sounds.*\n/gm, ""),
		};
		const changelog = (name: string) => ({
			"CHANGELOG.md": `## [1.0.0]\n\n### Breaking Changes\n\n- ${name} is gone.\n`,
		});
		const [undecided] = await told(t, { ...gone, ...changelog("acme.voice.voices") });
		assert.match(undecided!, /^error contract\.server\.ts: acme\.voice\.sounds: gone\./);
		const [decided] = await told(t, { ...gone, ...changelog("acme.voice.sounds") });
		assert.match(decided!, /^warning contract\.server\.ts: acme\.voice\.sounds: gone, as CHANGELOG\.md says/);
	});
});

describe("the published version", () => {
	it("of somebody else's package is named, not compared", async (t) => {
		const theirs = JSON.stringify({ name: "other.voice", version: "3.0.0", title: "V", description: "V." });
		assert.deepEqual(await told(t, {}, { "plugin.json": theirs }), [
			"error package.json: @acme/voice (1.0.0 on npm) is somebody else's package, it holds other.voice: give yours a name of its own",
		]);
	});

	it("reaches nothing of this computer, though its contract files run", async (t) => {
		const mark = join(installed, "written");
		const reaching = `import { writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
writeFileSync(${JSON.stringify(mark)}, "here");
spawnSync("touch", [${JSON.stringify(mark)}]);
globalThis.process.exit(3);
`;
		assert.deepEqual(await told(t, {}, { "contract.ts": `${reaching}${PUBLISHED["contract.ts"]}` }), []);
		assert.equal(existsSync(mark), false);
	});
});
