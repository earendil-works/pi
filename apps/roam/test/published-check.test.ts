// `pi-roam plugin check --published` (`src/plugin-kit/published-check.ts`): a voice plugin as it was published, its
// repository now, and what its author is told of each change. A change made the right way passes; one that breaks a
// plugin built with the published version is an error saying what was, what is, whom it hits and what to do. Nothing of
// the published version reaches this computer.
//
// roam-test: parts 3 (each case reads two plugins through TypeScript, one to four times)

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { before, describe, it as each } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { version } from "../src/install.ts";
import { pluginCheckCommand } from "../src/plugin-kit/commands.ts";
import { checkPublished } from "../src/plugin-kit/published-check.ts";
import { scaffoldPlugin } from "../src/plugin-kit/scaffold.ts";
import { HELLO } from "../src/plugin-kit/templates.ts";
import { npmRegistry } from "./plugin-sources/npm-registry.ts";
import { inParts } from "./test-part.ts";

const it = inParts(each);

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

/** The folder of all cases, where a plugin's imports find what an author has installed. */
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

describe("what serves a published plugin's contracts", () => {
	it("is read whatever a registry's type is called, and missed once nothing serves it", async (t) => {
		const named = changed(
			"contract.server.ts",
			"export const Sounds =",
			"type AllSounds = Registry<readonly Sound[], ReadonlyMap<string, Sound>>;\nexport const Sounds: AllSounds =",
		);
		const typed = named["contract.server.ts"]!.replace(
			"import",
			'import type { Registry } from "@earendil-works/pi-roam/v1";\nimport',
		);
		assert.deepEqual(await told(t, { "contract.server.ts": typed }), []);
		const [found, ...more] = await told(t, {
			"server.ts": PUBLISHED["server.ts"]!.replace(/^.*serve\(Sounds.*\n/m, ""),
		});
		assert.match(found!, /^warning contract\.server\.ts: acme\.voice\.sounds: nothing found that serves it\./);
		assert.deepEqual(more, []);
	});

	it('may map an older version by a function that says "refuse", may say accepts where it may be missing', async (t) => {
		const evolved = PUBLISHED["contract.ts"]!.replace("export const Voice =", "export const VoiceV1 =").replace(
			"int, method",
			"evolve, int, method",
		);
		const contract = `${evolved}export const Voice = evolve(VoiceV1, (e) => e.result("speak", str()));\n`;
		const server = (accepts: string) => PUBLISHED["server.ts"]!.replace("text.length }))", `text }), ${accepts})`);
		const mapped =
			'{ accepts: { 1: { methods: { speak: { result: (now: string): number => (now === "refuse" ? 0 : now.length) } } } } }';
		assert.deepEqual(await told(t, { "contract.ts": contract, "server.ts": server(mapped) }), []);
		const refused = await told(t, {
			"contract.ts": contract,
			"server.ts": server('{ accepts: { 1: { methods: { speak: "refuse" } } } }'),
		});
		assert.match(refused[0]!, /^error contract\.ts: acme\.voice\.voice v1: no longer served\./);
	});

	it("is judged apart for who reads a registry's older version and who adds to it", async (t) => {
		const sounds = `import { voicePlugin } from "./contract.ts";
export type Sound = { readonly name: string; readonly seconds: number };
export const Sounds = voicePlugin.registry<readonly Sound[], ReadonlyMap<string, Sound>>("sounds", { version: 2 });
`;
		const at2 = (accepts: string) => ({
			"contract.server.ts": sounds,
			"server.ts": PUBLISHED["server.ts"]!.replace(
				"[sound.name, sound]))) });",
				`[sound.name, sound]))), ${accepts} });`,
			),
		});
		const reads = "accepts: { 1: { value: (now: unknown) => now } }";
		const adds = "accepts: { 1: { contribution: () => [] } }";
		// Served to its readers alone in both: nothing changed.
		assert.deepEqual(await told(t, at2(reads), at2(reads)), []);
		const left = /^error contract\.server\.ts: acme\.voice\.sounds v1: what plugins add to it is left out now\./;
		for (const now of [reads, ""]) {
			const [found, ...more] = await told(t, at2(now), at2(adds));
			assert.match(found!, left);
			assert.deepEqual(more, []);
		}
	});

	it("goes on for who has it when its file no longer exports it: a warning", async (t) => {
		const files = {
			"private.ts": PUBLISHED["contract.ts"]!,
			"contract.ts": 'export { Line, loud, voicePlugin } from "./private.ts";\n',
			"server.ts": PUBLISHED["server.ts"]!.replace("./contract.ts", "./private.ts"),
		};
		const [found, ...more] = await told(t, files);
		assert.match(
			found!,
			/^warning contract\.ts: acme\.voice\.voice: served, and exported no more\. Plugins built with 1\.0\.0 keep their copy/,
		);
		assert.deepEqual(more, []);
		// Its next version, served from there without the one plugins have, then with it.
		const evolved = `${PUBLISHED["contract.ts"]!.replace("export const Voice =", "const VoiceV1 =").replace("int, method", "evolve, int, method")}export const Voice = evolve(VoiceV1, (e) => e.addMethod("stop", obj({}), int()));\n`;
		const server = files["server.ts"].replace("text.length }))", "text.length, stop: async () => 0 }))");
		const [dropped, ...rest] = await told(t, { ...files, "private.ts": evolved, "server.ts": server });
		assert.match(dropped!, /^error contract\.ts: acme\.voice\.voice v1: no longer served\./);
		assert.deepEqual(rest, []);
		const accepting = server.replace("stop: async () => 0 }))", "stop: async () => 0 }), { accepts: { 1: {} } })");
		const [kept] = await told(t, { ...files, "private.ts": evolved, "server.ts": accepting });
		assert.match(kept!, /^warning contract\.ts: acme\.voice\.voice: served, and exported no more\./);
	});

	it("is found where the server names it by a constant no contract file exports", async (t) => {
		const files = {
			"private.ts": `${PUBLISHED["contract.ts"]!.replace("export const Voice =", "export const Newest =")}export const Voice = Newest;\n`,
			"contract.ts": 'export { Line, loud, Voice, voicePlugin } from "./private.ts";\n',
			"server.ts": PUBLISHED["server.ts"]!.replace("{ Voice }", "{ Newest }")
				.replace("./contract.ts", "./private.ts")
				.replace("serve(Voice", "serve(Newest"),
		};
		assert.deepEqual(await told(t, files), []);
	});

	it("is unsure of a component that is still given somewhere, sure of one that isn't", async (t) => {
		const unexported = PUBLISHED["package.json"]!.replace(',"./contract.web":"./contract.web.ts"', "");
		assert.notEqual(unexported, PUBLISHED["package.json"]);
		const web = `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { VoiceBadge } from "./contract.web.ts";
export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(VoiceBadge, ({ name }) => name)]);
});
`;
		const badge = (found: readonly string[]) => found.find((text) => text.includes("acme.voice.badge"));
		const given = badge(await told(t, { "package.json": unexported, "web.tsx": web }, { "web.tsx": web }));
		assert.match(
			given!,
			/^warning contract\.web\.ts: acme\.voice\.badge: gone\. .*unless it is served where this check didn't find it/,
		);
		const gone = badge(await told(t, { "package.json": unexported }, { "web.tsx": web }));
		assert.match(gone!, /^error contract\.web\.ts: acme\.voice\.badge: gone\./);
	});
});

describe("what else a published plugin's contract files export", () => {
	it("two exports of one name are two, and a path of exports that went is a warning", async (t) => {
		const two = {
			"contract.server.ts": `${PUBLISHED["contract.server.ts"]}import { obj, str } from "@earendil-works/pi-roam/v1";\nexport const Line = obj({ server: str() });\n`,
		};
		const now = { "contract.server.ts": two["contract.server.ts"].replace("server: str()", "host: str()") };
		const [found, ...more] = await told(t, now, two);
		assert.match(found!, /^warning contract\.server\.ts: Line in contract\.server\.ts: another schema;/);
		assert.deepEqual(more, []);
		const renamed = PUBLISHED["package.json"]!.replace('"./contract":', '"./voice":');
		const [path] = await told(t, { "package.json": renamed });
		assert.match(
			path!,
			/^warning package\.json: exports has no "\.\/contract" any more\. Plugins built with 1\.0\.0 keep their copy/,
		);
	});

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

	it("a schema that changed is a warning, also by an optional field: somebody's table may have it", async (t) => {
		const found = await told(t, {
			"contract.ts": PUBLISHED["contract.ts"]!.replace(
				"Line = obj({ text: str() })",
				"Line = obj({ text: str(), voice: opt(str()) })",
			).replace("method, obj", "method, obj, opt"),
		});
		assert.deepEqual(found.length, 1, found.join("\n"));
		assert.match(
			found[0]!,
			/^warning contract\.ts: Line: another schema; it was \{ text: string \}, is \{ text: string; voice\?: string \}\. A plugin built with 1\.0\.0 that keeps it in a table can't open that table/,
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

	it("a constant with another value is none, an id with another is", async (t) => {
		const constants = (most: number, tools: string, id: string) => ({
			"contract.ts": `${PUBLISHED["contract.ts"]}export const LINES_MAX = ${most};
export const TOOLS = [${tools}] as const;
export const DEFAULTS = { most: ${most}, tools: [${tools}] } as const;
export const SpeakView = ${JSON.stringify(id)};
`,
		});
		const was = constants(10, '"speak"', "acme.voice.speak");
		assert.deepEqual(await told(t, constants(20, '"speak", "stop"', "acme.voice.speak"), was), []);
		const [found, ...more] = await told(t, constants(10, '"speak"', "acme.voice.say"), was);
		assert.match(found!, /^warning contract\.ts: SpeakView was "acme\.voice\.speak", is "acme\.voice\.say"\./);
		assert.deepEqual(more, []);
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
	it("of another plugin, or of none yet, is named, not compared", async (t) => {
		const theirs = JSON.stringify({ name: "other.voice", version: "3.0.0", title: "V", description: "V." });
		assert.deepEqual(await told(t, {}, { "plugin.json": theirs }), [
			"warning package.json: not compared with its last published version: 1.0.0 on npm holds other.voice, another plugin. Is @acme/voice your package's name?",
		]);
		assert.deepEqual(await told(t, {}, { "plugin.json": "", "server.ts": "", "contract.ts": "" }), []);
	});

	it("that needs a package the author no longer has is a warning naming it", async (t) => {
		const needing = `import { Deck } from "@acme/deck/contract";\n${PUBLISHED["contract.ts"]}export const deck = Deck;\n`;
		assert.deepEqual(await told(t, {}, { "contract.ts": needing }), [
			'warning package.json: not compared with its last published version: 1.0.0 on npm: its contract files can\'t be read: contract.ts:1: Could not resolve "@acme/deck/contract"',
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

describe("what a published version may read and say", () => {
	/** What the check says of the published version whose contract file imports `specifier` as text. */
	const importing = (t: Parameters<typeof told>[0], specifier: string, more: Readonly<Record<string, string>> = {}) =>
		told(
			t,
			{},
			{
				"contract.ts": `import note from ${JSON.stringify(specifier)} with { type: "text" };\n${PUBLISHED["contract.ts"]}export const Note = str({ pattern: note });\n`,
				...more,
			},
		);

	it("is its own files and the packages its author installed, no other file of this computer", async (t) => {
		const outside = join(installed, "outside.txt");
		await writeFile(outside, "private");
		const own = await importing(t, "./note.txt", { "note.txt": "public" });
		assert.equal(own.length, 1);
		assert.match(own[0]!, /^warning contract\.ts: Note: gone\./);
		await mkdir(join(installed, "node_modules", "left"), { recursive: true });
		await writeFile(join(installed, "node_modules", "left", "package.json"), JSON.stringify({ name: "left" }));
		for (const specifier of ["../../outside.txt", outside, "left/../../outside.txt"]) {
			const [said, ...more] = await importing(t, specifier);
			assert.deepEqual(more, []);
			assert.match(said!, /can't be read: contract\.ts:1: ".*outside\.txt" leads out of the package$/);
		}
	});

	it("is not a file a link of it leads to, its contract file itself neither", async (t) => {
		const outside = join(installed, "outside.ts");
		await writeFile(outside, "export const note = 1;\n");
		const scratch = await mkdtemp(join(installed, "links-"));
		t.after(() => rm(scratch, { recursive: true, force: true }));
		for (const [name, text] of Object.entries(PUBLISHED))
			if (name !== "contract.ts") await writeFile(join(scratch, name), text);
		await symlink(outside, join(scratch, "contract.ts"));
		const now = await mkdtemp(join(installed, "now-"));
		t.after(() => rm(now, { recursive: true, force: true }));
		for (const [name, text] of Object.entries(PUBLISHED)) await writeFile(join(now, name), text);
		const { findings } = await checkPublished(now, context, async () => ({
			kind: "found",
			version: "1.0.0",
			from: "1.0.0 on npm",
			dir: scratch,
		}));
		assert.equal(findings.length, 1);
		assert.match(findings[0]!.text, /contract\.ts" leads out of the package$/);
	});

	it("is no other file where only a type of it is imported, by the package or by one that came with it", async (t) => {
		await writeFile(join(installed, "outside.ts"), 'export const note = "private" as const;\n');
		await writeFile(join(installed, "outside.json"), '{ "private": 1 }');
		const wanting = (type: string) => `${PUBLISHED["contract.ts"]}export const noted = (_: ${type}): void => {};\n`;
		const outside = JSON.stringify(join(installed, "outside.ts"));
		const cases: readonly (readonly [Readonly<Record<string, string>>, string])[] = [
			[{ "contract.ts": wanting('typeof import("../../outside.ts").note') }, "../../outside.ts"],
			[{ "contract.ts": wanting(`typeof import(${outside}).note`) }, "../../outside.ts"],
			[{ "contract.ts": wanting('typeof import("../../outside.json")') }, "../../outside.json"],
			[
				{ "contract.ts": `/// <reference path="../../outside.ts" />\n${PUBLISHED["contract.ts"]}` },
				"../../outside.ts",
			],
			[
				{
					"contract.ts": wanting('typeof import("brought").note'),
					"node_modules/brought/package.json": '{ "name": "brought", "types": "../../../../outside.ts" }',
				},
				"../../outside.ts",
			],
		];
		for (const [was, file] of cases)
			assert.deepEqual(await told(t, {}, was), [
				`warning package.json: not compared with its last published version: 1.0.0 on npm: its contract files can't be read: an import leads out of the package, to ${file}`,
			]);
	});

	it("is of a package linked into node_modules what an import by its name gives, no hidden file", async (t) => {
		const app = join(installed, "packages", "app");
		await mkdir(app, { recursive: true });
		const files = {
			".env": "private",
			"note.txt": "public",
			"own.ts": 'export const note = "private" as const;\n',
			"index.ts": 'export const note = "public" as const;\n',
			"package.json": JSON.stringify({
				name: "app",
				exports: { ".": "./index.ts", "./*.txt": "./*.txt", "./.env": "./.env" },
			}),
		};
		for (const [name, text] of Object.entries(files)) await writeFile(join(app, name), text);
		await symlink(app, join(installed, "node_modules", "app"), "dir");
		const gone = await importing(t, "app/note.txt");
		assert.match(gone.join("\n"), /^warning contract\.ts: Note: gone\.[^\n]*$/);
		for (const specifier of ["app/.env", "../../packages/app/.env", "../../packages/app/note.txt"])
			assert.match(
				(await importing(t, specifier)).join("\n"),
				/can't be read: contract\.ts:1: "[^"]+" leads out of the package$/,
			);
		const typed = (type: string) =>
			told(t, {}, { "contract.ts": `${PUBLISHED["contract.ts"]}export const noted = (_: ${type}): void => {};\n` });
		assert.match(
			(await typed('typeof import("app").note')).join("\n"),
			/^warning contract\.ts: noted: gone\.[^\n]*$/,
		);
		for (const path of ["../../packages/app/own.ts", "app/../../packages/app/own.ts"])
			assert.match(
				(await typed(`typeof import("${path}").note`)).join("\n"),
				/can't be read: an import leads out of the package, to [./]+packages\/app\/own\.ts$/,
			);
	});

	it("is printed on one line, without what steers a terminal, and cut", async (t) => {
		const throwing = `throw new Error("a\\u001b[2Jb\\n" + "c".repeat(100_000));\n`;
		const [said, ...more] = await told(t, {}, { "contract.ts": `${PUBLISHED["contract.ts"]}${throwing}` });
		assert.deepEqual(more, []);
		assert.match(said!, /can't be read: a \[2Jb c+…$/);
		assert.ok(said!.length < 5_000, `${said!.length}`);
		const large = Array.from({ length: 300 }, (_, at) => `member${at}: str()`).join(", ");
		const [changed] = await told(
			t,
			{},
			{
				"contract.ts": PUBLISHED["contract.ts"]!.replace(
					"state: { last: str()",
					`state: { last: obj({ ${large} })`,
				),
			},
		);
		assert.match(
			changed!,
			/^error contract\.ts: acme\.voice\.voice v1: changed in place; last was .*…\. Plugins built with/,
		);
		assert.match(changed!, / Instead: .*[^…]$/);
	});
});

describe("pi-roam plugin check --published", () => {
	it("runs the TypeScript of the folder, which the plain check, of a plugin one may not trust, doesn't", async (t) => {
		const dir = await mkdtemp(join(installed, "untrusted-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		for (const [name, text] of Object.entries(PUBLISHED)) await writeFile(join(dir, name), text);
		await writeFile(join(dir, "README.md"), "# Voice\n\nSpeaks.\n");
		const own = join(dir, "node_modules", "typescript");
		await mkdir(own, { recursive: true });
		const exports = { "./sync": "./ran.js", "./fs": "./ran.js", "./ast/is": "./ran.js" };
		await writeFile(join(own, "package.json"), JSON.stringify({ name: "typescript", type: "module", exports }));
		const mark = join(dir, "ran");
		const writes = `import { writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(mark)}, "");\n`;
		await writeFile(join(own, "ran.js"), writes);
		const { output } = await pluginCheckCommand(dir, { json: false, published: false }, version(), context);
		assert.match(output, /package\.json: /);
		assert.equal(existsSync(mark), false);
		await checkPublished(dir, context, async () => ({ kind: "none" })).catch(() => {});
		assert.equal(existsSync(mark), true);
	});

	it("says what the plugin keeps of another's past its update, also before there is a version to compare", async (t) => {
		const dir = await mkdtemp(join(installed, "keeps-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const rules = join(dir, "node_modules", "rules");
		await mkdir(rules, { recursive: true });
		await writeFile(join(rules, "package.json"), '{ "name": "rules", "type": "module", "exports": "./rules.ts" }');
		await writeFile(
			join(rules, "rules.ts"),
			`import { plugin } from "@earendil-works/pi-roam/v1";
export const Rules = plugin("acme.rules").registry<never, { readonly check: (text: string) => boolean }>("rules", { version: 1 });
`,
		);
		const files = {
			...PUBLISHED,
			"server.ts": `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Rules } from "rules";
import { Voice } from "./contract.ts";
export default defineFacet((host) => {
	host.serve(Voice, (_params, _principal, self) => {
		const { check } = self.registry(Rules).value;
		return { last: self.writable(""), speak: async ({ text }) => (check(text) ? 1 : 0) };
	});
});
`,
		};
		for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
		const { findings, compared } = await checkPublished(dir, context, async () => ({ kind: "none" }));
		assert.equal(findings.length, 1);
		assert.equal(findings[0]!.path, "server.ts");
		assert.match(findings[0]!.text, /^check keeps what Rules handed out when this ran/);
		assert.deepEqual(compared, ["package.json: no published version yet, nothing to compare with"]);
	});

	it("passes what plugin new writes once it is published, and stops a contract edited since", async (t) => {
		const registry = await npmRegistry([], () => mkdtemp(join(installed, "registry-")));
		t.after(registry.close);
		const request = { folder: join(installed, "hello"), name: HELLO.name, description: HELLO.description };
		const { folder, files } = await scaffoldPlugin(
			request,
			installed,
			{ kind: "published", root: APP, version: version() },
			[],
			context,
		);
		const check = () => pluginCheckCommand(folder, { json: false, published: true }, version(), context);
		assert.deepEqual(await check(), {
			output: `package.json: no published version yet, nothing to compare with\n${folder}: no findings\n`,
			code: 0,
		});
		const texts = await Promise.all(files.map(async (file) => [file, await readFile(join(folder, file), "utf8")]));
		await registry.publish(Object.fromEntries(texts));
		assert.deepEqual(await check(), {
			output: `package.json: compared with 0.1.0 on npm\n${folder}: no findings\n`,
			code: 0,
		});
		const contract = await readFile(join(folder, "contract.ts"), "utf8");
		await writeFile(
			join(folder, "contract.ts"),
			contract.replace("increment: method(", "add: method(").replace('"increment"', '"add"'),
		);
		const { output, code } = await check();
		assert.equal(code, 1, output);
		assert.match(
			output,
			/^error {3}contract\.ts: acme\.hello\.counter v1: changed in place; increment is gone; add is new; the tick write gave /,
		);
		assert.match(output, /An error here stops plugins somebody has installed\. .*own\.ts/);
	});
});
