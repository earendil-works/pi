// The files `pi-roam plugin new` writes (writing-plugins.md, step 1): the counter recipe (`docs/recipes/rc-counter`,
// read from the running Pi Roam's files) renamed for the new plugin, so the starter is the recipe CI type-checks and
// tests, beside what is written here: the manifest, the maker, the messages, `package.json`, the README, the CHANGELOG
// and the config files. Pure: the scaffold reads the recipe and writes the result.

import type { PluginName } from "@earendil-works/pi-roam/v1";
import { NODE_ENGINE, TOOL_PINS } from "./pins.ts";

/** The new plugin as its files name it: its manifest name, title and description, all checked before. */
export type NewPluginNames = { readonly name: string; readonly title: string; readonly description: string };

/**
 * Which Pi Roam the repository depends on: the published package, or a local release's tarballs (`--release
 * <release>`).
 */
export type PiRoamSource =
	| { readonly kind: "published"; readonly root: string; readonly version: string }
	| {
			readonly kind: "release";
			readonly root: string;
			readonly version: string;
			readonly spec: string;
			readonly overrides: Readonly<Record<string, string>>;
	  };

/**
 * The example plugin's names (`examples/hello`, `npm run examples:write`): what `pi-roam plugin new` writes for them.
 */
export const HELLO = {
	// A literal that is a plugin name.
	name: "acme.hello" as PluginName,
	title: "Hello",
	description: "A starter plugin: a counter with a view.",
} as const;

/** The recipe's files the repository takes, by their path in the recipe and in the repository alike. */
export const RECIPE_FILES = [
	"contract.ts",
	"server.ts",
	"web.tsx",
	"test/server.test.ts",
	"test/counter-view.test.tsx",
] as const;

/** A file of `RECIPE_FILES`. */
export type RecipeFile = (typeof RECIPE_FILES)[number];

/** Where the recipe's files are below Pi Roam's root. */
export const RECIPE_FOLDER = "docs/recipes/rc-counter";

/**
 * The repository's files for `names` against the Pi Roam in `roam`, from the recipe's texts in `recipe`: each path
 * relative to the repository, sorted.
 */
export function repositoryFiles(
	names: NewPluginNames,
	roam: PiRoamSource,
	recipe: Readonly<Record<RecipeFile, string>>,
): ReadonlyMap<string, string> {
	const maker = makerName(names.name);
	const files = new Map<string, string>([
		[".gitignore", "node_modules/\n"],
		["CHANGELOG.md", "## [0.1.0]\n\n### Added\n\n- First version.\n"],
		["README.md", readme(names)],
		["biome.json", '{ "root": true, "extends": ["@earendil-works/pi-roam/biome.plugin.json"] }\n'],
		["messages.ts", messages(maker)],
		["package.json", packageJson(names, roam)],
		["plugin.json", manifest(names)],
		["plugin.ts", pluginTs(names.name, maker)],
		["tsconfig.json", TSCONFIG],
	]);
	for (const file of RECIPE_FILES) files.set(file, renamed(recipe[file], names.name, maker));
	return new Map([...files].sort(([a], [b]) => (a < b ? -1 : 1)));
}

/** The maker's identifier for plugin `name`: its last part in camel case, then `Plugin` (`readingListPlugin`). */
export function makerName(name: string): string {
	const words = name.split(".").at(-1)!.split("-");
	return `${words[0]}${words
		.slice(1)
		.map((word) => word[0]!.toUpperCase() + word.slice(1))
		.join("")}Plugin`;
}

/** The title a plugin gets without one: its name's last part, dashes as spaces, the first letter upper (`Reading list`). */
export function derivedTitle(name: string): string {
	const words = name.split(".").at(-1)!.replaceAll("-", " ");
	return words[0]!.toUpperCase() + words.slice(1);
}

/** The recipe's names, each replaced at once (a new name may hold an old one): the plugin's and its maker's. */
function renamed(text: string, name: string, maker: string): string {
	const replacements: Readonly<Record<string, string>> = {
		"acme.counter": name,
		counterPlugin: maker,
	};
	return text.replace(RECIPE_NAMES, (found) => replacements[found]!);
}

/** The recipe's names `renamed` replaces. */
const RECIPE_NAMES = /acme\.counter|counterPlugin/g;

/** `README.md`: the title, the description, and the commands that build and test it. */
function readme({ title, description }: NewPluginNames): string {
	return [
		`# ${title}`,
		"",
		description,
		"",
		"## Develop",
		"",
		"```sh",
		"npm install --ignore-scripts",
		"npm run format",
		"npm run check",
		"npm test",
		"npm run test:page",
		"```",
		"",
		"`npm run test:page` runs the view in a page of a real browser: it needs Chrome or Chromium (`CHROMIUM_BIN` names one it",
		"doesn't find by itself).",
		"",
		"`package.json` names one exact version of `@earendil-works/pi-roam` in `devDependencies`: a newer Pi goes on giving this",
		"plugin the contracts of that version. To use something newer, raise it with `npm install --save-dev --save-exact",
		"@earendil-works/pi-roam@<version>` and the peer range with it (`^<version>`), then run the check and the tests, also when a",
		"bot proposes it (`pi:writing-plugins` §7).",
		"",
		"## Tools for agents",
		"",
		"The starter has none. Give them through a set (a kind made with `toolSwitches`), so each place decides which of them its",
		'agents have: the recipe "I want to give agents tools" in Pi Roam\'s docs (`pi:recipes`) is a whole plugin to copy from.',
		"",
		"## Other plugins",
		"",
		"A plugin this one can't work without goes into `plugin.json`: `requires`, and `requiresFrom` with where it comes from, so",
		'an install brings it along: the recipe "I want my plugin to bring the plugins it needs" (`pi:recipes`).',
		"",
		"Other plugins may use what `contract.ts` exports, each built with the release of this one it was written for. So once",
		'released, a contract changes only by its next version, the older ones still served: `pi:plugins` §6, "When other plugins',
		'use yours".',
		"",
	].join("\n");
}

/** `plugin.json`: the manifest, its version the package's. */
function manifest({ name, title, description }: NewPluginNames): string {
	const fields = {
		$schema: "https://pi.dev/schemas/pi-roam-plugin.schema.json",
		name,
		version: "0.1.0",
		title,
		description,
	};
	return `${JSON.stringify(fields, null, "\t")}\n`;
}

/** `plugin.ts`: the maker, with a header saying why it is a module of its own. */
function pluginTs(name: string, maker: string): string {
	return [
		"// The maker of the plugin's names: each is `<name>.<short>` (writing-plugins.md, step 1). A module of its own that",
		"// imports nothing of the plugin's, so every file declaring a name imports it without a cycle.",
		"",
		'import { plugin } from "@earendil-works/pi-roam/v1";',
		"",
		"// The maker of the plugin's names.",
		`export const ${maker} = plugin(${JSON.stringify(name)});`,
		"",
	].join("\n");
}

/**
 * The maker's module as the plugin's files import it. A constant, never spelled inside an import's text here: the
 * release build reads such text in a compiled module as an import of a file it must ship.
 */
const MAKER_MODULE = "./plugin.ts";

/** `messages.ts`: the recipe's keys, in English and German (a third party's plugin has no translations entry). */
function messages(maker: string): string {
	return [
		"// The plugin's texts people read: its ticks' labels, its kind's and view's titles, its button.",
		"",
		`import { ${maker} } from ${JSON.stringify(MAKER_MODULE)};`,
		"",
		`export const messages = ${maker}.messages({`,
		"\ten: {",
		'\t\tkindTitle: "Counter",',
		'\t\tview: "Count",',
		'\t\ttickRead: "Read",',
		'\t\ttickWrite: "Count",',
		'\t\tincrement: "+1",',
		"\t},",
		"\tde: {",
		'\t\tkindTitle: "Zähler",',
		'\t\tview: "Stand",',
		'\t\ttickRead: "Lesen",',
		'\t\ttickWrite: "Zählen",',
		'\t\tincrement: "+1",',
		"\t},",
		"});",
		"",
	].join("\n");
}

/** `tsconfig.json`: Pi Roam's tsconfig base, over the repository's flat files and its tests. */
const TSCONFIG = `{
	"extends": "@earendil-works/pi-roam/tsconfig.plugin.json",
	"include": ["*.ts", "*.tsx", "test/**/*"]
}
`;

/**
 * The scripts: format, check (tsc, Biome, `pi-roam plugin check`), the server tests and the page tests; `npm publish` runs
 * the check, the server tests (the page tests need a browser, which a publishing machine may lack) and the comparison
 * with the last published version first.
 */
const SCRIPTS = {
	format: "biome check --write .",
	check: "tsc -p . && biome check --error-on-warnings . && pi-roam plugin check .",
	test: 'node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 "test/*.test.ts"',
	"test:page":
		'node --disable-warning=ExperimentalWarning --import @earendil-works/pi-roam/v1/testing/register --test --test-timeout=120000 --test-force-exit "test/*.test.tsx"',
	prepublishOnly: "npm run check && npm test && pi-roam plugin check --published .",
};

/**
 * The npm keyword (and GitHub topic) that marks a package as a Pi Roam plugin: npm's search finds every one by
 * `keywords:pi-roam-plugin`, GitHub's by `topic:pi-roam-plugin`. Its own, never the coding agent's `pi-package`: that
 * gallery would offer a Roam plugin to the coding agent, which can't load it.
 */
export const PI_ROAM_KEYWORD = "pi-roam-plugin";

/**
 * `package.json`: the plugin's name with `.` as `-` (the author scopes it before publishing), the manifest's
 * description, the keyword npm finds it by and a license (MIT, the author's to change), its contract exported,
 * `@earendil-works/pi-roam` a peer (`^` its version, as an older Pi Roam builds the plugin with its own contract files)
 * and an exact dev dependency, whose contracts every Pi gives the plugin (a release's tarball with its workspace packages
 * as `overrides`), the tools Pi Roam is checked with. No `repository`:
 * the new folder has no remote yet (step 8 of writing-plugins.md says to add it).
 */
function packageJson({ name, description }: NewPluginNames, roam: PiRoamSource): string {
	const fields = {
		name: name.replaceAll(".", "-"),
		version: "0.1.0",
		description,
		keywords: [PI_ROAM_KEYWORD],
		license: "MIT",
		type: "module",
		exports: { "./contract": "./contract.ts" },
		engines: { node: NODE_ENGINE },
		peerDependencies: { "@earendil-works/pi-roam": `^${roam.version}` },
		devDependencies: { "@earendil-works/pi-roam": roam.kind === "release" ? roam.spec : roam.version, ...TOOL_PINS },
		...(roam.kind === "release" ? { overrides: roam.overrides } : {}),
		scripts: SCRIPTS,
	};
	return `${JSON.stringify(fields, null, "\t")}\n`;
}
