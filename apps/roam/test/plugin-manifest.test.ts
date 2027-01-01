// The manifest's reader (`src/plugin-manifest.ts`): `readManifest` judges `plugin.json`'s text field by field against
// its bounds (refused, never cut), answers the name even when another field is refused, takes Pi Roam's version for a
// shipped plugin and warns on an unknown icon or field, quoting what it echoes within the name bound; `pluginTsName`
// reads the one `plugin("…")` declaration of a maker in the repo's form (the formatter's line breaks, comments between
// tokens), never one in a comment or in text, and declines what it can't judge; `reservedName` and `pluginNameProblem`
// agree with `plugin()`.

import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { MANIFEST_BOUNDS, type PluginName, plugin } from "@earendil-works/pi-roam/v1";
import * as web from "@earendil-works/pi-roam/v1/web";
import { pluginNameProblem } from "../src/api/v1/shared/plugin.ts";
import { PLUGIN_ICONS, pluginTsName, quoted, readManifest, reservedName } from "../src/plugin-manifest.ts";

const ROAM = "9.9.9";

/** A valid manifest of someone else's plugin, with `fields` over it. */
function manifest(fields: Record<string, unknown> = {}): string {
	return JSON.stringify({
		name: "acme.polls",
		version: "1.2.0",
		title: "Polls",
		description: "Polls and votes.",
		...fields,
	});
}

/** `text`'s refusal, failing when it was read. */
function refusal(text: string, origin: "earendil" | "installed" | "yours" = "yours") {
	const read = readManifest(text, origin, ROAM);
	assert.equal(read.kind, "refused", text);
	return read as Extract<typeof read, { kind: "refused" }>;
}

describe("readManifest", () => {
	it("reads a valid manifest with its defaults", () => {
		const read = readManifest(manifest(), "yours", ROAM);
		assert.deepEqual(read, {
			kind: "read",
			manifest: {
				name: "acme.polls",
				version: "1.2.0",
				title: "Polls",
				description: "Polls and votes.",
				icon: null,
				requires: [],
				default: "on",
			},
			warnings: [],
		});
	});

	it("reads every field and keeps `$schema` without a warning, also its name from before the rename", () => {
		for (const schema of ["pi-roam-plugin.schema.json", "p4-plugin.schema.json"]) {
			const read = readManifest(
				manifest({
					$schema: `https://pi.dev/schemas/${schema}`,
					icon: "how_to_vote",
					requires: ["pi.markdown-documents", "acme.tools"],
					default: "off",
				}),
				"installed",
				ROAM,
			);
			assert.equal(read.kind, "read", schema);
			if (read.kind !== "read") return;
			assert.equal(read.manifest.icon, "how_to_vote");
			assert.deepEqual(read.manifest.requires, ["pi.markdown-documents", "acme.tools"]);
			assert.equal(read.manifest.default, "off");
			assert.deepEqual(read.warnings, [], schema);
		}
	});

	it("refuses text that is no JSON object, and a name missing or no plugin name, saying none", () => {
		for (const text of ["{", "[]", "null", '"x"', "{}"]) assert.equal(refusal(text).name, undefined, text);
		assert.match(refusal("{").error, /^plugin\.json: not JSON/);
		assert.equal(refusal("[]").error, "plugin.json: not an object");
		assert.equal(refusal("{}").error, "plugin.json: name: missing");
		assert.equal(refusal(manifest({ name: 3 })).error, "plugin.json: name: not a string");
		for (const name of ["Acme.Polls", "acme..polls", "pi", "mcp.tools", "acme_polls"]) {
			const refused = refusal(manifest({ name }));
			assert.equal(refused.name, undefined, name);
			assert.equal(refused.error, `plugin.json: name: ${JSON.stringify(name)}: ${pluginNameProblem(name)}`);
		}
	});

	it("answers the name when another field is refused", () => {
		const refused = refusal(manifest({ title: 7 }));
		assert.equal(refused.name, "acme.polls");
		assert.equal(refused.error, "plugin.json: title: not a string");
	});

	it("refuses each field that is missing, of the wrong type or empty, naming it", () => {
		const cases: [Record<string, unknown>, string][] = [
			[{ version: undefined }, "version: missing (every plugin outside Pi Roam's own has one)"],
			[{ version: 1 }, "version: not a string"],
			[{ title: undefined }, "title: missing"],
			[{ title: " " }, "title: empty"],
			[{ description: undefined }, "description: missing"],
			[{ description: ["x"] }, "description: not a string"],
			[{ icon: 4 }, "icon: not a string"],
			[{ requires: "pi.markdown-documents" }, "requires: not a list of plugin names"],
			[{ requires: [1] }, "requires: not a list of plugin names"],
			[{ requires: ["Bad"] }, `requires: "Bad": ${pluginNameProblem("Bad")}`],
			[{ requires: ["pi.markdown-documents", "pi.markdown-documents"] }, 'requires: "pi.markdown-documents" twice'],
			[{ default: "maybe" }, 'default: neither "on" nor "off"'],
		];
		for (const [fields, error] of cases) {
			// `JSON.stringify` leaves an undefined field out: the field is missing.
			assert.equal(refusal(manifest(fields)).error, `plugin.json: ${error}`, JSON.stringify(fields));
		}
	});

	it("takes each field at its bound and refuses it one past, never cutting it", () => {
		const name = `acme.${"a".repeat(MANIFEST_BOUNDS.name - 5)}`;
		assert.equal(name.length, MANIFEST_BOUNDS.name);
		assert.equal(readManifest(manifest({ name }), "yours", ROAM).kind, "read");
		assert.equal(
			refusal(manifest({ name: `${name}b` })).error,
			`plugin.json: name: "${name}…": longer than 128 characters`,
		);
		for (const [field, max] of [
			["title", MANIFEST_BOUNDS.title],
			["description", MANIFEST_BOUNDS.description],
			["version", MANIFEST_BOUNDS.version],
		] as const) {
			const at = readManifest(manifest({ [field]: "x".repeat(max) }), "yours", ROAM);
			assert.equal(at.kind === "read" && at.manifest[field].length, max, field);
			assert.equal(
				refusal(manifest({ [field]: "x".repeat(max + 1) })).error,
				`plugin.json: ${field}: longer than ${max} characters`,
			);
		}
	});

	it("counts a field's characters as code points: a character outside the Basic Multilingual Plane is one", () => {
		const wide = "\u{1F600}";
		assert.equal(readManifest(manifest({ title: wide.repeat(MANIFEST_BOUNDS.title) }), "yours", ROAM).kind, "read");
		assert.equal(
			refusal(manifest({ title: wide.repeat(MANIFEST_BOUNDS.title + 1) })).error,
			`plugin.json: title: longer than ${MANIFEST_BOUNDS.title} characters`,
		);
	});

	it("takes Pi Roam's version for a shipped plugin: none written is fine, a written one warns", () => {
		const shipped = JSON.stringify({
			name: "pi.markdown-documents",
			title: "Markdown documents",
			description: "Markdown documents.",
		});
		const read = readManifest(shipped, "earendil", ROAM);
		assert.equal(read.kind === "read" && read.manifest.version, ROAM);
		assert.deepEqual(read.kind === "read" && read.warnings, []);
		const written = readManifest(JSON.stringify({ ...JSON.parse(shipped), version: "1.0.0" }), "earendil", ROAM);
		assert.equal(written.kind === "read" && written.manifest.version, ROAM);
		assert.deepEqual(written.kind === "read" && written.warnings, [
			"version: a shipped plugin's version is Pi Roam's; leave it out",
		]);
		assert.equal(
			refusal(shipped, "yours").error,
			"plugin.json: version: missing (every plugin outside Pi Roam's own has one)",
		);
		assert.equal(
			refusal(shipped, "yours").name,
			"pi.markdown-documents",
			"the name is answered: the reserved rule comes first",
		);
	});

	it("warns on an unknown icon (the default icon shows), an unknown field and a $schema not a string, and still reads", () => {
		const read = readManifest(manifest({ icon: "rocket_launch", homepage: "https://acme.example" }), "yours", ROAM);
		assert.equal(read.kind, "read");
		if (read.kind !== "read") return;
		assert.equal(read.manifest.icon, null);
		assert.deepEqual(read.warnings, [
			'icon: "rocket_launch" is no icon of Pi Roam\'s set; the default icon shows',
			'unknown field "homepage"',
		]);
		const schema = readManifest(manifest({ $schema: 3 }), "yours", ROAM);
		assert.deepEqual(schema.kind === "read" && schema.warnings, ["$schema: not a string"]);
	});
});

describe("readManifest's requiresFrom", () => {
	const requires = ["acme.votes", "pi.files"];

	it("reads where required plugins come from: each source as its lossless request, with the lowest version if given", () => {
		const requiresFrom = {
			"acme.votes": { source: "https://github.com/acme/votes.git@next", atLeast: "2.0.0-beta.1" },
		};
		const read = readManifest(manifest({ requires, requiresFrom }), "installed", ROAM);
		assert.ok(read.kind === "read", JSON.stringify(read));
		assert.deepEqual(read.warnings, []);
		assert.deepEqual(read.manifest.requires, requires);
		assert.deepEqual(read.manifest.requiresFrom, [
			{ plugin: "acme.votes", source: "git:https://github.com/acme/votes@next", atLeast: "2.0.0-beta.1" },
		]);
		const npm = { "acme.votes": { source: "npm:@acme/votes" } };
		const plain = readManifest(manifest({ requires, requiresFrom: npm }), "installed", ROAM);
		assert.deepEqual(plain.kind === "read" && plain.manifest.requiresFrom, [
			{ plugin: "acme.votes", source: "npm:@acme/votes" },
		]);
	});

	it("reads the docs' manifests without a warning", () => {
		for (const doc of ["plugins.md", "recipes.md"]) {
			const text = readFileSync(new URL(`../docs/${doc}`, import.meta.url), "utf8");
			const manifests = [...text.matchAll(/```json\n([^`]*"requiresFrom"[^`]*)```/g)].map(([, json]) => json ?? "");
			assert.equal(manifests.length, 1, doc);
			const read = readManifest(manifests[0] ?? "", "installed", ROAM);
			assert.ok(read.kind === "read" && read.manifest.requiresFrom !== undefined, JSON.stringify(read));
			assert.deepEqual(read.warnings, [], doc);
		}
	});

	it("leaves the manifest as it was where it says none: no field, or an empty one", () => {
		for (const fields of [{ requires }, { requires, requiresFrom: {} }]) {
			const read = readManifest(manifest(fields), "installed", ROAM);
			assert.ok(read.kind === "read" && !("requiresFrom" in read.manifest), JSON.stringify(read));
		}
	});

	it("refuses an entry that breaks its rule, naming its plugin, never quoting a source; an unknown field warns", () => {
		const source = "npm:@acme/votes";
		const written = "write npm:<package>, git:<host>/<path> or a git URL";
		const cases: [unknown, string][] = [
			[["acme.votes"], "not an object of sources by plugin name"],
			[{ "acme.other": { source } }, '"acme.other": not in requires'],
			[{ constructor: { source } }, '"constructor": not in requires'],
			[{ "acme.votes": source }, '"acme.votes": not { "source": …, "atLeast": … }'],
			[{ "acme.votes": {} }, `"acme.votes": source: ${written}`],
			[{ "acme.votes": { source: "@acme/votes" } }, `"acme.votes": source: ${written}`],
			[{ "acme.votes": { source: "~/code/votes" } }, `"acme.votes": source: ${written}`],
			// Mario, ERNDL-2015: the newest wins, so a fixed version would only make conflicts.
			...["npm:@acme/votes@1.2.0", "npm:@acme/votes@^1", "npm:@acme/votes@next"].map((fixed): [unknown, string] => [
				{ "acme.votes": { source: fixed } },
				'"acme.votes": source: takes no version, range or tag: the newest is installed, "atLeast" says the lowest that will do',
			]),
			...["git:g.test/votes@tags/v1", `git:g.test/votes@${"a".repeat(40)}`].map((fixed): [unknown, string] => [
				{ "acme.votes": { source: fixed } },
				`"acme.votes": source: takes no tag or commit: a branch's newest is installed, "atLeast" says the lowest version that will do`,
			]),
			[{ "acme.votes": { source: "https://ann:tok@github.com/acme/votes" } }, `"acme.votes": source: ${written}`],
			[{ "acme.votes": { source, atLeast: "1.4" } }, '"acme.votes": atLeast: not a full version (1.2.0)'],
			[{ "acme.votes": { source, atLeast: "^2" } }, '"acme.votes": atLeast: not a full version (1.2.0)'],
			[{ "acme.votes": { source, atLeast: 2 } }, '"acme.votes": atLeast: not a full version (1.2.0)'],
		];
		for (const [requiresFrom, error] of cases)
			assert.equal(refusal(manifest({ requires, requiresFrom })).error, `plugin.json: requiresFrom: ${error}`);
		const read = readManifest(
			manifest({ requires, requiresFrom: { "acme.votes": { source, optional: true } } }),
			"installed",
			ROAM,
		);
		assert.deepEqual(read.kind === "read" && read.warnings, ['requiresFrom: "acme.votes": unknown field "optional"']);
	});
});

describe("quoted", () => {
	it("quotes a value whole up to the name bound, past it cut there with …, also in a warning", () => {
		const at = "a".repeat(MANIFEST_BOUNDS.name);
		assert.equal(quoted(at), JSON.stringify(at));
		assert.equal(quoted(`${at}b`), JSON.stringify(`${at}…`));
		const icon = `${"a".repeat(64)}b`;
		const read = readManifest(manifest({ icon }), "yours", ROAM);
		assert.deepEqual(read.kind === "read" && read.warnings, [
			`icon: "${icon}" is no icon of Pi Roam's set; the default icon shows`,
		]);
	});
});

describe("the icon set", () => {
	it("holds exactly the icons /v1/web exports, by Material name", () => {
		const exported = Object.keys(web).filter((name) => name.endsWith("Icon") && !name.startsWith("use"));
		const names = exported.map((icon) =>
			icon
				.slice(0, -"Icon".length)
				.replace(/([a-z0-9])([A-Z])/g, "$1_$2")
				.replace(/([a-z])(\d+)$/, "$1_$2")
				.toLowerCase(),
		);
		assert.ok(names.length > 50, "/v1/web exports the icon components");
		assert.deepEqual(
			[...PLUGIN_ICONS].sort(),
			names.sort(),
			"When /v1/web icons change, update PLUGIN_ICONS in src/plugin-manifest.ts and ICONS in " +
				"src/things/shown-plugins.ts, then run npm run generate:schemas in apps/roam for schemas/pi-roam-plugin.schema.json",
		);
	});
});

describe("pluginTsName", () => {
	it("reads the repo's form: header, import, doc comment", () => {
		const text = `// The maker of the Markdown documents plugin's names (target §2, "Names"): each is
// \`pi.markdown-documents.<short>\`.

import { plugin } from "@earendil-works/pi-roam/v1";

/** The maker of the plugin's names. */
export const markdownDocumentsPlugin = plugin("pi.markdown-documents");
`;
		assert.deepEqual(pluginTsName(text), { kind: "name", name: "pi.markdown-documents" });
	});

	it("reads every real maker of the built-ins and the recipes", () => {
		const app = join(import.meta.dirname, "..");
		const makers = [
			...readdirSync(join(app, "plugins")).map((folder) => join(app, "plugins", folder, "plugin.ts")),
			...readdirSync(join(app, "docs/recipes")).map((folder) => join(app, "docs/recipes", folder, "plugin.ts")),
		].filter((path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true);
		assert.ok(makers.length >= 36, `${makers.length} makers`);
		for (const path of makers) assert.equal(pluginTsName(readFileSync(path, "utf8")).kind, "name", path);
	});

	it("reads a declaration the formatter split over four lines, with a trailing comma", () => {
		const name = `acme.${"a".repeat(80)}.${"b".repeat(80)}`;
		const text = `/** The maker. */\nexport const longPlugin =\n\tplugin(\n\t\t"${name}",\n\t);\n`;
		assert.deepEqual(pluginTsName(text), { kind: "name", name });
	});

	it("takes the same whitespace in a call and a declaration, and a comment between tokens as whitespace", () => {
		const documents = readFileSync(join(import.meta.dirname, "../plugins/markdown-documents/plugin.ts"), "utf8");
		const pi = { kind: "name", name: "pi.markdown-documents" };
		assert.deepEqual(pluginTsName(documents.replace("= plugin(", "= plugin (")), pi);
		assert.deepEqual(pluginTsName(documents.replace("= plugin(", "= plugin\n(")), pi);
		assert.deepEqual(pluginTsName('export/*one*/const p = plugin("pi.markdown-documents");'), pi);
		assert.deepEqual(pluginTsName('export const café = plugin("pi.markdown-documents")'), pi);
		assert.deepEqual(
			pluginTsName('// src/*.ts\n/** Documents */\nexport const p = plugin("pi.markdown-documents");'),
			pi,
		);
		assert.equal(pluginTsName(`${documents}const second = plugin (name);`).kind, "declined");
		assert.equal(
			pluginTsName('export const p = plugin("pi.markdown-documents");\nconst q = plugin<Name>(name);').kind,
			"declined",
		);
	});

	it("never reads a declaration from a trailing comment or from text", () => {
		const documents = readFileSync(join(import.meta.dirname, "../plugins/markdown-documents/plugin.ts"), "utf8");
		const computed = documents.replace(
			'= plugin("pi.markdown-documents");',
			'= make(name); // previously export const markdownDocumentsPlugin = plugin("pi.markdown-documents");',
		);
		assert.equal(pluginTsName(computed).kind, "declined");
		assert.equal(
			pluginTsName(
				'import { plugin } from "@earendil-works/pi-roam/v1"; // export const old = plugin("pi.markdown-documents");\nexport const p = plugin(name);',
			).kind,
			"declined",
		);
		assert.deepEqual(
			pluginTsName(
				'const example = `export const p = plugin("pi.markdown-documents");`;\nexport const p = makePlugin(name);',
			),
			{ kind: "declined", why: "a plugin(…) call inside a string" },
		);
		assert.deepEqual(pluginTsName('const doc = "see plugin (x)";\nexport const p = plugin("acme.p");'), {
			kind: "declined",
			why: "a plugin(…) call inside a string",
		});
		const substitution = ["const t = `$", '{a}`;\nexport const p = plugin("acme.p");'].join("");
		assert.deepEqual(pluginTsName(substitution), { kind: "declined", why: "a template with a substitution" });
		assert.deepEqual(pluginTsName('const s = "open\nexport const p = plugin("acme.p");'), {
			kind: "declined",
			why: "a string is left open",
		});
		// A `//` comment ends at any of JavaScript's line ends: a second call after one is seen.
		for (const end of ["\r", "\u2028", "\u2029"])
			assert.equal(
				pluginTsName(`export const p = plugin("pi.markdown-documents"); // old${end}const q = plugin(name);`).kind,
				"declined",
				JSON.stringify(end),
			);
		// A regular expression's text is no code: a slash outside a comment or string declines.
		assert.deepEqual(
			pluginTsName(
				'const example = /export const p = plugin("pi.markdown-documents")/;\nexport const p = makePlugin(name);',
			),
			{ kind: "declined", why: "a regular expression or a division" },
		);
		// A comment marker inside a string is text: it neither opens a comment nor hides what follows.
		assert.deepEqual(pluginTsName('const glob = "src/*.ts";\nexport const p = plugin("acme.p");'), {
			kind: "name",
			name: "acme.p",
		});
	});

	it("skips `//` lines and `/* */` spans, which neither hide nor fake a declaration", () => {
		const hidden = `// export const a = plugin("acme.fake");\n/* export const b = plugin("acme.fake2") */\nexport const c = plugin("acme.real");\n`;
		assert.deepEqual(pluginTsName(hidden), { kind: "name", name: "acme.real" });
		const commentedOut = `/*\nexport const c = plugin("acme.real");\n*/\n`;
		assert.equal(pluginTsName(commentedOut).kind, "declined");
	});

	it("declines an unterminated comment, no declaration, two, or a second plugin( call", () => {
		assert.deepEqual(pluginTsName(`/* open\nexport const a = plugin("acme.a");`), {
			kind: "declined",
			why: "a comment is left open",
		});
		assert.equal(pluginTsName(`export const a = plugin(NAME);`).kind, "declined");
		assert.equal(pluginTsName(``).kind, "declined");
		assert.equal(
			pluginTsName(`export const a = plugin("acme.a");\nexport const b = plugin("acme.b");`).kind,
			"declined",
		);
		assert.equal(pluginTsName(`export const a = plugin("acme.a");\nconst b = plugin(other);`).kind, "declined");
	});
});

describe("pluginNameProblem and reservedName", () => {
	it("pluginNameProblem is what plugin() throws", () => {
		for (const name of ["Acme", "a..b", "pi", "mcp.x", `a${".b".repeat(64)}`]) {
			const problem = pluginNameProblem(name);
			assert.ok(problem !== undefined, name);
			assert.throws(() => plugin(name), { message: `plugin ${JSON.stringify(name)}: ${problem}` });
		}
		for (const name of ["acme.polls", "pi.markdown-documents", "earendil"])
			assert.equal(pluginNameProblem(name), undefined);
	});

	it("reserves earendil, and every name under pi or earendil", () => {
		for (const name of ["earendil", "earendil.tools", "pi.markdown-documents", "pi.a.b"])
			assert.equal(reservedName(name as PluginName), true, name);
		for (const name of ["acme.pi", "pinot.notes", "earendils", "acme.earendil"])
			assert.equal(reservedName(name as PluginName), false, name);
	});
});
