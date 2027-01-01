// The plugins Pi can't run without (`src/required-plugins.ts`), the verdict over judged discoveries built here: the
// seeds (the base's names, the admin's `required`, every plugin of an admin's source, a test's own), an admin's
// `required` counted only from shipped or admin plugins, a source's refused folder, problem or missing link refused
// naming the source, the closure over `requires` (a cycle ends, reasons flat, the chain rebuilt in the message),
// promotion over a switch, a denied requirement, a missing name (a refused holder's reason), the shipped root listing
// none of Pi's plugins, a base job's missing facet, `omitted`, and a targeted apply changing requiredness outside what
// it takes (also one removed inside its scope). A shadowed copy never holds a name (the selection's rule): only the chosen
// one counts. The base's six stay closed: the checkout's built-ins with their jobs' facets, requiring only each other;
// every runtime import of another built-in by one of them is a hard edge (its `requires`) or a soft one (`SOFT`, why).

import assert from "node:assert/strict";
import { existsSync, globSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join, resolve, sep } from "node:path";
import { describe, it } from "node:test";
import type { DiscoveryProblem, Plugin } from "@earendil-works/chord/plugins";
import type { PluginManifest, PluginName, PluginVerdict, RequiredWhy } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { build } from "esbuild";
import type { ConfigSource } from "../src/api/v1/shared/config-layer.ts";
import { PLUGINS } from "../src/install.ts";
import { NO_PLUGIN_POLICY, type PluginPolicy } from "../src/plugin-policy.ts";
import type { FolderVerdict, SelectionSnapshot } from "../src/plugin-selection.ts";
import {
	BASE_REQUIRED,
	type RequiredPlugins,
	RequiredRefused,
	type RequiredScope,
	requiredPlugins,
	requiredVerdict,
} from "../src/required-plugins.ts";
import type { PluginSource, RootSet } from "../src/root-set.ts";
import { REQUIRED_BUILT_INS } from "./support.ts";

/** The roots of the cases: Pi's shipped plugins, the sources' links, the owner's folder, a test's own. */
const SHIPPED = "/opt/pi/plugins";
const LINKS = "/data/plugin-sources";
const OWN = "/home/ana/.config/pi/plugins";
const TESTED = "/tmp/tested";

/** The device policy's file. */
const ADMIN: ConfigSource = { kind: "file", path: "/etc/pi/pi.json" };

/** An admin's source as the root set names it. */
const TOOLS: PluginSource = { kind: "admin", source: "npm:@acme/tools", origin: ADMIN };

/** The base's job facets of each base plugin, as the checkout has them. */
const BASE_FACETS: Readonly<Record<string, readonly string[]>> = {
	"pi.sign-in": ["server", "web"],
	"pi.chrome": ["server", "web"],
	"pi.things": ["web"],
	"pi.host-bridge": ["server", "web"],
	"pi.control": ["server", "worker", "web"],
	"pi.runner": ["server", "worker"],
};

/** One judged folder: its Chord name, root, claim, verdict, facets and `requires`. */
function folder(
	dir: string,
	claim: string | undefined,
	options: {
		readonly root?: string;
		readonly refused?: string;
		readonly facets?: readonly string[];
		readonly requires?: readonly string[];
	} = {},
): FolderVerdict {
	const root = options.root ?? SHIPPED;
	const plugin: Plugin = {
		name: dir,
		dir: `${root}/${dir}`,
		root,
		repo: root,
		required: false,
		layout: "directory",
		facets: Object.fromEntries((options.facets ?? ["server"]).map((kind) => [kind, `${root}/${dir}/${kind}.ts`])),
		package: undefined,
	};
	const verdict: PluginVerdict =
		options.refused === undefined ? { kind: "chosen" } : { kind: "refused", reason: options.refused };
	const manifest: PluginManifest | null =
		claim === undefined
			? null
			: {
					name: ids.plugin(claim),
					version: "1.0.0",
					title: claim,
					description: "",
					icon: null,
					requires: (options.requires ?? []).map((name) => ids.plugin(name)),
					default: "on",
				};
	return {
		// The verdict reads the Chord record of a candidate only.
		candidate: { plugin } as FolderVerdict["candidate"],
		manifest,
		warnings: [],
		verdict,
		claim: claim === undefined ? undefined : ids.plugin(claim),
	};
}

/** The base's six as shipped, each with its job's facets (`facets` overrides one's). */
function base(facets: Readonly<Record<string, readonly string[]>> = {}): FolderVerdict[] {
	return [...BASE_REQUIRED.keys()].map((name) =>
		folder(name.slice("pi.".length), name, { facets: facets[name] ?? BASE_FACETS[name] }),
	);
}

/** A judged discovery of `verdicts`, with `problems`. */
function snapshot(verdicts: readonly FolderVerdict[], problems: readonly DiscoveryProblem[] = []): SelectionSnapshot {
	return {
		discovery: { plugins: verdicts.map(({ candidate }) => candidate.plugin), shadowed: [], problems },
		verdicts,
		rows: [],
		locations: new Map(),
	};
}

/** The root set of the cases: each plugin's source by its root, a link of the sources root by `links`. */
function rootSet(
	links: Readonly<Record<string, PluginSource>> = {},
	expected: ReturnType<RootSet["expectedAdmin"]> = [],
): RequiredPlugins["rootSet"] {
	const byRoot = (root: string, entry: string | undefined): PluginSource => {
		if (root === SHIPPED) return { kind: "shipped" };
		if (root === TESTED) return { kind: "tested" };
		if (root === OWN) return { kind: "own_folder", root: OWN };
		return links[entry ?? ""] ?? { kind: "owner", source: entry ?? "" };
	};
	return {
		roots: [{ path: SHIPPED, origin: "earendil", required: true }],
		sourceOf: (plugin) => byRoot(plugin.root, plugin.name.split("/", 1)[0]),
		problemSource: (problem) => byRoot(problem.root, problem.entry),
		expectedAdmin: () => expected,
	};
}

/** The verdict of `verdicts` with `options`: the policy, the root set's links, omitted names, the scope. */
function verdictOf(
	verdicts: readonly FolderVerdict[],
	options: {
		readonly policy?: PluginPolicy;
		readonly links?: Readonly<Record<string, PluginSource>>;
		readonly expected?: ReturnType<RootSet["expectedAdmin"]>;
		readonly problems?: readonly DiscoveryProblem[];
		readonly omitted?: readonly string[];
		readonly scope?: RequiredScope;
	} = {},
) {
	const policy = options.policy ?? NO_PLUGIN_POLICY;
	const required = requiredPlugins(
		policy,
		rootSet(options.links, options.expected),
		new Set((options.omitted ?? []).map((name) => ids.plugin(name))),
	);
	return requiredVerdict(required, snapshot(verdicts, options.problems), policy, options.scope ?? { kind: "all" });
}

/** The required set of an accepted verdict, as `[name, why]` pairs. */
function accepted(verdict: ReturnType<typeof verdictOf>): [PluginName, RequiredWhy][] {
	assert.equal(verdict.kind, "ok", verdict.kind === "refused" ? verdict.error.message : "");
	return verdict.kind === "ok" ? [...verdict.required] : [];
}

/** The problems of a refused verdict (`why`: the rule's message when it isn't refused). */
function refused(verdict: ReturnType<typeof verdictOf>, why: string): readonly string[] {
	assert.equal(verdict.kind, "refused", why);
	if (verdict.kind !== "refused") return [];
	assert.ok(verdict.error instanceof RequiredRefused);
	return verdict.error.problems;
}

/** A device policy requiring `required` and denying `deny`, set in the admin's file. */
function policy(options: { readonly required?: readonly string[]; readonly deny?: readonly string[] }): PluginPolicy {
	return {
		...NO_PLUGIN_POLICY,
		required: { names: new Set((options.required ?? []).map((name) => ids.plugin(name))), origin: ADMIN },
		deny: { names: new Set((options.deny ?? []).map((name) => ids.plugin(name))), origin: ADMIN },
	};
}

const BASE: RequiredWhy = { kind: "base" };

/** `name` as a plugin name. */
const n = (name: string): PluginName => ids.plugin(name);

describe("the required set's seeds", () => {
	it("are the base's six, the admin's required names and every chosen plugin of an admin's source or a test's", () => {
		const verdicts = [
			...base(),
			folder("ssh", "pi.ssh"),
			folder("notes", "acme.notes"),
			folder("tools/tools", "acme.tools", { root: LINKS }),
			folder("mine/mine", "ana.mine", { root: LINKS }),
			folder("probe", "test.probe", { root: TESTED }),
		];
		const required = accepted(
			verdictOf(verdicts, { policy: policy({ required: ["acme.notes"] }), links: { tools: TOOLS } }),
		);
		assert.deepEqual(required, [
			...[...BASE_REQUIRED.keys()].map((name) => [name, BASE]),
			[n("acme.notes"), { kind: "admin", origin: ADMIN }],
			[n("acme.tools"), { kind: "admin_source", source: "npm:@acme/tools", origin: ADMIN }],
			[n("test.probe"), BASE],
		]);
	});

	it("counts an admin's required name only from a shipped or an admin's plugin: an owner's copy is missing", () => {
		for (const root of [OWN, LINKS]) {
			const problems = refused(
				verdictOf([...base(), folder("tools", "acme.tools", { root })], {
					policy: policy({ required: ["acme.tools"] }),
				}),
				"an owner's copy of an admin's required name counts as missing",
			);
			assert.deepEqual(problems, ["acme.tools (required by /etc/pi/pi.json), which isn't installed"]);
		}
	});

	it("refuses an admin source's refused folder, and a problem discovery attributes to it, naming the source", () => {
		const problems = refused(
			verdictOf(
				[...base(), folder("tools/tools", "acme.tools", { root: LINKS, refused: "plugin.json: bad title" })],
				{
					links: { tools: TOOLS, broken: TOOLS },
					problems: [
						{
							path: `${LINKS}/broken/package.json`,
							error: "not JSON",
							root: LINKS,
							required: false,
							entry: "broken",
						},
					],
				},
			),
			"an admin source's refused folder or problem refuses the discovery",
		);
		assert.deepEqual(problems, [
			"acme.tools from npm:@acme/tools (/etc/pi/pi.json): plugin.json: bad title",
			`npm:@acme/tools (/etc/pi/pi.json): ${LINKS}/broken/package.json: not JSON`,
		]);
	});

	it("reports nothing of an owner's link: its problem and its folder are only absent", () => {
		const verdict = verdictOf(
			[...base(), folder("mine/mine", "ana.mine", { root: LINKS, refused: "plugin.json: bad" })],
			{
				problems: [{ path: `${LINKS}/gone`, error: "no such folder", root: LINKS, required: false, entry: "gone" }],
			},
		);
		assert.equal(accepted(verdict).length, BASE_REQUIRED.size);
	});

	it("refuses an admin source whose link leads nowhere, naming it; an owner's dangling link is only absent", () => {
		const expected = [{ entry: "tools", source: "npm:@acme/tools", origin: ADMIN }];
		assert.deepEqual(refused(verdictOf(base(), { expected }), "a dangling admin link is refused"), [
			"npm:@acme/tools, which /etc/pi/pi.json loads, supplied no plugin (its link leads nowhere)",
		]);
		accepted(
			verdictOf([...base(), folder("tools/tools", "acme.tools", { root: LINKS })], {
				expected,
				links: { tools: TOOLS },
			}),
		);
		// An owner's folder of the link's name, in the owner's root or as an owner's link, supplies nothing of the admin's.
		for (const root of [OWN, LINKS])
			assert.deepEqual(
				refused(verdictOf([...base(), folder("tools", "acme.other", { root })], { expected }), "masked"),
				["npm:@acme/tools, which /etc/pi/pi.json loads, supplied no plugin (its link leads nowhere)"],
			);
	});
});

describe("the closure over requires", () => {
	it("promotes each requirement with flat reasons (its parent, its chain's seed), through a cycle", () => {
		const verdicts = [
			...base(),
			folder("a", "acme.a", { requires: ["acme.b"] }),
			folder("b", "acme.b", { requires: ["acme.c"] }),
			folder("c", "acme.c", { requires: ["acme.a"] }),
		];
		const required = new Map(accepted(verdictOf(verdicts, { policy: policy({ required: ["acme.a"] }) })));
		assert.deepEqual(
			required.get(n("acme.b")),
			{ kind: "required_by", parent: n("acme.a"), seed: n("acme.a") },
			"a requirement promoted by its parent",
		);
		assert.deepEqual(required.get(n("acme.c")), { kind: "required_by", parent: n("acme.b"), seed: n("acme.a") });
		assert.deepEqual(required.get(n("acme.a")), { kind: "admin", origin: ADMIN }, "the seed keeps its own reason");
	});

	it("refuses a missing requirement with its chain rebuilt, and a refused holder with its reason", () => {
		const verdicts = [
			...base(),
			folder("a", "acme.a", { requires: ["acme.b"] }),
			folder("b", "acme.b", { requires: ["acme.c"] }),
			folder("c", "acme.c", { refused: 'plugin.json: "acme.c" is also claimed by c2' }),
		];
		assert.deepEqual(
			refused(verdictOf(verdicts, { policy: policy({ required: ["acme.a"] }) }), "a missing requirement is refused"),
			[
				'acme.a (required by /etc/pi/pi.json) requires acme.b, which requires acme.c, which is refused: plugin.json: "acme.c" is also claimed by c2',
			],
		);
		assert.deepEqual(refused(verdictOf(base().slice(1)), "a missing base plugin is refused"), [
			"Pi can't run without pi.sign-in (it authenticates every link and makes the owner link), which isn't installed",
		]);
	});

	it("refuses a required plugin's requirement the device policy denies, with its chain", () => {
		const verdicts = [
			...base(),
			folder("tools", "acme.tools", { requires: ["pi.files"] }),
			folder("files", "pi.files"),
		];
		assert.deepEqual(
			refused(
				verdictOf(verdicts, { policy: policy({ required: ["acme.tools"], deny: ["pi.files"] }) }),
				"a denied requirement is refused",
			),
			["acme.tools (required by /etc/pi/pi.json) requires pi.files, which /etc/pi/pi.json denies"],
		);
	});

	it("leaves out what `omitted` names: no seed, no requirement", () => {
		const verdicts = base().filter(({ claim }) => claim !== n("pi.chrome"));
		const required = accepted(verdictOf(verdicts, { omitted: ["pi.chrome"] }));
		assert.ok(!required.some(([name]) => name === n("pi.chrome")));
	});
});

describe("the base's own checks", () => {
	it("refuses a base plugin without a facet its job needs", () => {
		assert.deepEqual(refused(verdictOf(base({ "pi.runner": ["server"] })), "a base job's missing facet is refused"), [
			"pi.runner has no worker facet: Pi can't run without it (it starts every session's worker)",
		]);
	});

	it("says the shipped root lists none of Pi's plugins, with discovery's reason", () => {
		const problem: DiscoveryProblem = { path: SHIPPED, error: "missing", root: SHIPPED, required: true };
		assert.deepEqual(refused(verdictOf([], { problems: [problem] }), "an empty shipped root is refused"), [
			`the built-in plugins folder ${SHIPPED} lists none of Pi's plugins: ${SHIPPED}: missing`,
		]);
	});
});

describe("a targeted apply", () => {
	/** An admin's required plugin that now requires files, which nothing required before. */
	const verdicts = [...base(), folder("tools", "acme.tools", { requires: ["pi.files"] }), folder("files", "pi.files")];
	const tools = policy({ required: ["acme.tools"] });
	/** What the running hosts were delivered: the six and tools, each by its Chord name. */
	const before = new Map<PluginName, string>([
		...[...BASE_REQUIRED.keys()].map((name) => [name, name.slice("pi.".length)] as const),
		[n("acme.tools"), "tools"],
	]);

	it("is refused, needs Apply, when it would make a plugin required outside what it takes", () => {
		const scope: RequiredScope = { kind: "only", taken: (name) => name === "tools", delivered: before };
		assert.deepEqual(
			refused(verdictOf(verdicts, { policy: tools, scope }), "a targeted apply changing requiredness needs Apply"),
			["needs Apply: pi.files is now required by acme.tools; Apply delivers it"],
		);
	});

	it("passes when it takes that plugin too, or the set is unchanged; Apply passes", () => {
		const both: RequiredScope = {
			kind: "only",
			taken: (name) => name === "tools" || name === "files",
			delivered: before,
		};
		accepted(verdictOf(verdicts, { policy: tools, scope: both }));
		const delivered = new Map([...before, [n("pi.files"), "files"]]);
		accepted(verdictOf(verdicts, { policy: tools, scope: { kind: "only", taken: () => false, delivered } }));
		accepted(verdictOf(verdicts, { policy: tools, scope: { kind: "all" } }));
	});

	it("takes a required plugin removed inside its scope by the Chord name it was delivered under", () => {
		// A test's own plugin, required, gone from its root: no holder now, only the name it ran under.
		const delivered = new Map([...before, [n("test.gone"), "gone"]]);
		const plain = [...base(), folder("tools", "acme.tools")];
		const only = (taken: string): RequiredScope => ({ kind: "only", taken: (name) => name === taken, delivered });
		accepted(verdictOf(plain, { policy: tools, scope: only("gone") }));
		assert.deepEqual(refused(verdictOf(plain, { policy: tools, scope: only("tools") }), "outside its scope"), [
			"needs Apply: test.gone is no longer required; Apply delivers it",
		]);
	});
});

describe("the base's required set, closed", () => {
	it("names the checkout's built-ins with the facets their jobs need, requiring only each other", async () => {
		const names: PluginName[] = [];
		for (const folder of REQUIRED_BUILT_INS) {
			const manifest = JSON.parse(await readFile(join(PLUGINS, folder, "plugin.json"), "utf8")) as {
				readonly name: PluginName;
				readonly requires?: readonly PluginName[];
			};
			names.push(manifest.name);
			const job = BASE_REQUIRED.get(manifest.name);
			assert.ok(job !== undefined, `${folder}'s ${manifest.name} is a base plugin`);
			for (const kind of job.facets) {
				const files = [`${kind}.ts`, `${kind}.tsx`].map((file) => join(PLUGINS, folder, file));
				assert.ok(
					files.some((file) => existsSync(file)),
					`${manifest.name} has its ${kind} facet`,
				);
			}
			for (const requirement of manifest.requires ?? [])
				assert.ok(BASE_REQUIRED.has(requirement), `${manifest.name} requires only base plugins: ${requirement}`);
		}
		assert.deepEqual(names.toSorted(), [...BASE_REQUIRED.keys()].toSorted(), "the test's folders are the six");
	});
});

/**
 * The edges from a base plugin to another built-in that its base job doesn't need, each with why: what is left is a
 * hard edge, its manifest's `requires`. A pair is one line; one not here and not in `requires` fails "the derived set".
 */
const SOFT: ReadonlyMap<string, string> = new Map([
	["pi.chrome -> pi.preferences", "theme, text size, language: a preference's default while nobody serves it"],
	[
		"pi.chrome -> pi.commands",
		"the command menu's app and target pages: component tokens and a hook, nothing drawn without it",
	],
	["pi.chrome -> pi.mentions", "rankLabel, a pure helper bundled into the chrome"],
	["pi.control -> pi.chrome", "the Plugins app's id, bundled into the tool cards for their link to the Plugins page"],
	[
		"pi.control -> pi.environments",
		"the agents' apply and restart on This device; the owner's object and commands need only the base",
	],
	["pi.control -> pi.harness", "the agents' plugin tools on the worker"],
	["pi.control -> pi.transcript", "the agents' tools' cards on the page"],
	["pi.host-bridge -> pi.preferences", "the theme after the first frame: the bridge starts with the remembered one"],
	["pi.host-bridge -> pi.mentions", "a drag's mention files, read by an object of their own (none without Mentions)"],
	["pi.sign-in -> pi.backup", "the owner's sign-ins carried over a restore: a contribution and bundled helpers"],
	[
		"pi.sign-in -> pi.things",
		"Sign in another device's QR code and the ways to reach the Pi: component tokens, nothing drawn without it",
	],
	["pi.things -> pi.auth", "sets SignInResume on Make requests without needing Auth to be loaded"],
	[
		"pi.things -> pi.coding",
		"the plugins' items of the rail's rows, two registries: a row's menu in Settings has none without it",
	],
	["pi.things -> pi.environments", "Machine's name, data bundled into the invite dialog"],
	[
		"pi.things -> pi.commands",
		"the command menu's target pages: component tokens and a hook, nothing drawn without it",
	],
	["pi.things -> pi.mentions", "rankLabel, a pure helper bundled into the things plugin"],
]);

describe("the derived set", () => {
	it("classifies every runtime import of another built-in by a base plugin: its requires (hard) or SOFT (with why)", async () => {
		// The built-ins by folder, and each one's manifest.
		const manifests = new Map<string, { readonly name: PluginName; readonly requires?: readonly PluginName[] }>();
		for (const entry of await readdir(PLUGINS, { withFileTypes: true })) {
			const text = await readFile(join(PLUGINS, entry.name, "plugin.json"), "utf8").catch(() => undefined);
			if (entry.isDirectory() && text !== undefined) manifests.set(entry.name, JSON.parse(text));
		}
		// Every production file of the six (no tests, specs or fixtures). esbuild drops type-only and unused imports, as
		// at run time: an import left is an edge the code takes when it runs.
		const entries = REQUIRED_BUILT_INS.flatMap((folder) =>
			globSync("**/*.{ts,tsx}", { cwd: join(PLUGINS, folder) })
				.filter((file) => !/(^|\/)(test|spec|fixtures)\//.test(file) && !/\.(test|d)\.tsx?$/.test(file))
				.map((file) => join(PLUGINS, folder, file)),
		);
		const built = await build({
			entryPoints: entries,
			bundle: true,
			write: false,
			metafile: true,
			outdir: "/derived",
			logLevel: "silent",
			platform: "neutral",
			// Every import kept as written: the entries' own imports are what the metafile lists.
			plugins: [
				{
					name: "external",
					setup: (b) =>
						b.onResolve({ filter: /.*/ }, (args) =>
							args.kind === "entry-point" ? undefined : { path: args.path, external: true },
						),
				},
			],
		});
		const unclassified: string[] = [];
		const used = new Set<string>();
		for (const [file, input] of Object.entries(built.metafile.inputs)) {
			const from = REQUIRED_BUILT_INS.find((folder) => resolve(file).startsWith(join(PLUGINS, folder) + sep));
			if (from === undefined) continue;
			const source = manifests.get(from)!;
			for (const { path } of input.imports) {
				const to = /^@earendil-works\/pi-roam\/v1\/(?:(?:server|worker|web)\/)?([\w-]+)$/.exec(path)?.[1];
				const target = to === undefined || to === from ? undefined : manifests.get(to);
				if (target === undefined || source.requires?.includes(target.name)) continue;
				const pair = `${source.name} -> ${target.name}`;
				used.add(pair);
				if (!SOFT.has(pair)) unclassified.push(`${pair} (${file})`);
			}
		}
		assert.deepEqual([...new Set(unclassified)], [], "every edge out of a base plugin is in its requires or in SOFT");
		assert.deepEqual(
			[...SOFT.keys()].filter((pair) => !used.has(pair)),
			[],
			"SOFT names only edges the code has",
		);
	});
});
