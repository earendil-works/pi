// What an install brings along (`src/plugin-sources/install.ts`), over a stand-in Pi: plugins that are here, sources
// staged from a table, every staging and discard recorded. A required plugin with a source is staged when it isn't here
// and updated by its own source when it is too old; what those plugins require follows, a cycle ends; one here that
// will do is kept whatever source it came from; a name without a source brings nothing; whatever can't be brought
// refuses the whole, saying who needs it, with every copy discarded. Pure: no server, no fetch.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type Artifact,
	BACKGROUND_CONTEXT as context,
	type PluginManifest,
	type PluginName,
	type PluginRow,
	type PluginSourceKey,
	type PluginSwitch,
	withCancel,
} from "@earendil-works/pi-roam/v1";
import type { SourceView } from "../../src/plugin-sources/effective.ts";
import {
	changedSince,
	type InstalledNow,
	type InstallStaging,
	type StagedInstall,
	stageInstall,
} from "../../src/plugin-sources/install.ts";
import { parseSource, requestOf, sourceKey, symlinkName } from "../../src/plugin-sources/source.ts";
import type { Staged, StageResult } from "../../src/plugin-sources/staging.ts";

/** Where a plugin of a test says one it requires comes from: a source, or one with a lowest version; none: a name alone. */
type Needs = Readonly<Record<string, string | { readonly source: string; readonly atLeast: string } | null>>;

/** The manifest of plugin `name` at `version`, requiring `needs`. */
function manifest(name: string, version: string, needs: Needs): PluginManifest {
	const requiresFrom = Object.entries(needs).flatMap(([plugin, from]) =>
		from === null ? [] : [{ plugin: plugin as PluginName, ...(typeof from === "string" ? { source: from } : from) }],
	);
	return {
		name: name as PluginName,
		version,
		title: name,
		description: name,
		icon: null,
		requires: Object.keys(needs) as PluginName[],
		...(requiresFrom.length === 0 ? {} : { requiresFrom }),
		default: "on",
	};
}

/** Source text `source` as the base reads it. */
function read(source: string): { readonly key: PluginSourceKey; readonly request: string } {
	const spec = parseSource(source, undefined);
	assert.ok(spec.kind !== "refused", source);
	return { key: sourceKey(spec), request: requestOf(spec) };
}

/** npm source `source` staged at `version`, holding `manifests`. */
function staged(source: string, version: string, ...manifests: readonly PluginManifest[]): Staged {
	const { key, request } = read(source);
	const link = symlinkName(key);
	return {
		kind: "staged",
		source: key,
		request,
		label: request,
		artifact: { kind: "npm", name: key.slice("npm:".length), version },
		link,
		copy: `${key}@${version}`,
		plugins: manifests.map((each) => ({
			path: "",
			chordName: link,
			dir: "/copy",
			facets: ["server"],
			manifest: each,
			requires: each.requires,
			plugin: undefined as never,
		})),
		peers: [],
		offered: [],
		against: { generation: undefined, revision: 1 },
		warnings: [],
		external: false,
		pinned: false,
	};
}

/** The device policy's lock. */
const DENIED: PluginSwitch = {
	kind: "locked",
	on: false,
	by: { kind: "denied", origin: { kind: "file", path: "/etc/pi/pi.json" } },
};

/** The usual source: `npm:<name>` at `version` with the one plugin acme.`name`, requiring `needs`. */
const one = (name: string, version: string, needs: Needs = {}) =>
	staged(`npm:${name}`, version, manifest(`acme.${name}`, version, needs));

/** A plugin that is here: its version, where it comes from, whether it is off. */
type Here = {
	readonly version: string;
	/** Its listed source (`view`'s fields over a followed app source of npm), or a folder of the owner's plugins. */
	readonly source?: string;
	readonly view?: Partial<SourceView>;
	readonly origin?: "earendil";
	readonly off?: true;
	/** What a discovery made now finds of it, where that isn't its version: another version, or nothing. */
	readonly found?: string | null;
};

/**
 * A stand-in Pi: what is here, what a request stages, the switches of plugins that aren't here yet or are locked, why
 * the whole is refused.
 */
function pi(fields: {
	readonly here?: Readonly<Record<string, Here>>;
	readonly stages?: readonly Staged[];
	readonly listed?: readonly string[];
	readonly switches?: Readonly<Record<string, PluginSwitch>>;
	readonly refusal?: string;
}) {
	const { here = {}, stages = [], listed = [] } = fields;
	const asked: string[] = [];
	const discarded: Staged[] = [];
	const views = new Map(
		[...listed, ...Object.values(here).flatMap(({ source }) => (source === undefined ? [] : [source]))].map(
			(text) => {
				const { key, request } = read(text);
				const version = Object.values(here).find(({ source }) => source === text)?.version ?? "1.0.0";
				const running: Artifact = { kind: "npm", name: key.slice("npm:".length), version };
				const over = Object.values(here).find(({ source }) => source === text)?.view;
				const view = { source: key, label: text, request, layer: "app", pinned: false, spec: { kind: "npm" } };
				return [symlinkName(key), { ...view, mayRun: running, ...over } as SourceView] as const;
			},
		),
	);
	const now: InstalledNow = {
		plugin: (name) => {
			const found = here[name];
			if (found === undefined) return undefined;
			// The fields an install reads of a row.
			return {
				plugin: found.source === undefined ? `mine-${name}` : symlinkName(read(found.source).key),
				dir: `/plugins/${name}`,
				origin: found.origin ?? "yours",
				manifest: { name, version: found.version, default: "on" },
			} as unknown as PluginRow;
		},
		found: (row) => {
			const each = here[row.dir.slice("/plugins/".length)];
			const version = each?.found === undefined ? each?.version : each.found;
			return version == null || row.manifest === null ? undefined : { ...row.manifest, version };
		},
		refusal: async () => fields.refusal,
		under: (link) =>
			Object.keys(here).filter((name) => now.plugin(name as PluginName)?.plugin === link) as PluginName[],
		switchOf: (name, byDefault) =>
			fields.switches?.[name] ?? {
				kind: "free",
				on: here[name] ? !here[name].off : byDefault === "on",
				from: "default",
			},
		list: {
			root: "/sources",
			sources: [...views.values()],
			dropped: [],
			fileEntries: [],
			fileProblems: [],
			byLink: (link) => views.get(link),
		},
		home: "/home/nobody",
	};
	const staging: InstallStaging = {
		now: async () => now,
		stage: async (request): Promise<StageResult> => {
			asked.push(request);
			return stages.find((each) => each.request === request) ?? { kind: "failed", why: `${request}: offline` };
		},
		discard: async (each) => void discarded.push(each),
		within: 60_000,
	};
	return { staging, now, asked, discarded };
}

/** `asked` staged as an install over `world`, failing the test when it isn't. */
async function installOf(asked: Staged, world: ReturnType<typeof pi>): Promise<StagedInstall> {
	const install = await stageInstall(asked, world.staging, context);
	assert.ok(install.kind === "install", JSON.stringify(install));
	assert.deepEqual(world.discarded, [], "a staged install keeps its copies");
	return install;
}

/** Why `asked` over `world` is refused or failed, every copy staged for it discarded, itself first. */
async function refusalOf(asked: Staged, world: ReturnType<typeof pi>): Promise<string> {
	const result = await stageInstall(asked, world.staging, context);
	assert.ok(result.kind !== "install", "not staged");
	assert.equal(world.discarded[0], asked);
	return result.why;
}

/** What `install` brings along: each source's request, as an add or an update. */
const brought = (install: StagedInstall) =>
	install.required.map(({ kind, staged: { request } }) => `${kind} ${request}`);

describe("what an install brings along", () => {
	it("nothing for names without a source, whatever stands of them; what is here and off is offered, as ever", async () => {
		const asked = one("asked", "1.0.0", { "acme.gone": null, "acme.off": null, "acme.on": null });
		const world = pi({ here: { "acme.off": { version: "1.0.0", off: true }, "acme.on": { version: "0.1.0" } } });
		const install = await installOf(asked, world);
		assert.deepEqual(world.asked, []);
		assert.deepEqual([install.required, install.offered], [[], ["acme.off"]]);
	});

	it("a missing plugin from its source, then what that one requires, each once: a cycle ends", async () => {
		const asked = one("a", "1.0.0", { "acme.b": "npm:b" });
		const world = pi({
			stages: [
				one("b", "1.0.0", { "acme.c": "npm:c@^2" }),
				staged("npm:c@^2", "2.1.0", manifest("acme.c", "2.1.0", { "acme.a": "npm:a", "acme.b": "npm:b" })),
			],
		});
		assert.deepEqual(brought(await installOf(asked, world)), ["add npm:b", "add npm:c@^2"]);
		assert.deepEqual(world.asked, ["npm:b", "npm:c@^2"]);
	});

	it("ends a cycle at the source asked for also when it is asked for from another source than the cycle names", async () => {
		const asked = staged("npm:my-fork", "1.0.0", manifest("acme.a", "1.0.0", { "acme.b": "npm:b" }));
		const world = pi({ stages: [one("b", "1.0.0", { "acme.a": "npm:a" })] });
		assert.deepEqual(brought(await installOf(asked, world)), ["add npm:b"]);
	});

	it("keeps one that is here and will do, whatever source it came from, and offers it when it is off", async () => {
		const asked = one("asked", "1.0.0", {
			"acme.b": { source: "npm:b", atLeast: "1.2.0" },
			"acme.c": "npm:c",
		});
		const world = pi({
			here: { "acme.b": { version: "1.2.0", source: "npm:b-fork" }, "acme.c": { version: "0.0.1", off: true } },
		});
		const install = await installOf(asked, world);
		assert.deepEqual([world.asked, install.required, install.offered], [[], [], ["acme.c"]]);
	});

	it("updates one too old through the source it came from, still offering it when it is off, and brings what the newer one requires", async () => {
		const asked = one("asked", "1.0.0", { "acme.b": { source: "npm:b", atLeast: "1.2.0" } });
		const world = pi({
			here: { "acme.b": { version: "1.1.0", source: "npm:b-fork", off: true } },
			stages: [staged("npm:b-fork", "1.3.0", manifest("acme.b", "1.3.0", { "acme.c": "npm:c" })), one("c", "1.0.0")],
		});
		const install = await installOf(asked, world);
		assert.deepEqual(brought(install), ["update npm:b-fork", "add npm:c"]);
		assert.deepEqual(install.required[0]?.kind === "update" && install.required[0].from, {
			kind: "npm",
			name: "b-fork",
			version: "1.1.0",
		});
		assert.deepEqual(install.offered, ["acme.b"]);
	});

	it("takes one source for two of its plugins, and for two plugins asking for versions that fit: the narrower request", async () => {
		const b = (version: string, request: string) => staged(request, version, manifest("acme.b", version, {}));
		const chosen = async (first: string, second: string, version: string) => {
			const asked = staged(
				"npm:asked",
				"1.0.0",
				manifest("acme.x", "1.0.0", { "acme.b": first }),
				manifest("acme.y", "1.0.0", { "acme.b": second }),
			);
			const world = pi({ stages: [b(version, first), b(version, second)] });
			return brought(await installOf(asked, world));
		};
		for (const [first, second] of [
			["npm:b", "npm:b@^1.2"],
			["npm:b@^1", "npm:b@1.2.0"],
			["npm:b@^1", "npm:b@~1.2"],
			["npm:b", "npm:b@next"],
		] as const) {
			assert.deepEqual(await chosen(first, second, "1.2.0"), [`add ${second}`]);
			assert.deepEqual(await chosen(second, first, "1.2.0"), [`add ${second}`], "whichever is met first");
		}
		// Two ranges that overlap: the first one's, when what it resolves to is in the other too.
		assert.deepEqual(await chosen("npm:b@>=1 <3", "npm:b@>=2 <4", "2.5.0"), ["add npm:b@>=1 <3"]);
	});

	it("takes one source for two of its plugins", async () => {
		const asked = staged(
			"npm:asked",
			"1.0.0",
			manifest("acme.x", "1.0.0", { "acme.b": "npm:b@^1", "acme.b2": "npm:b@^1" }),
			manifest("acme.y", "1.0.0", { "acme.b": { source: "npm:b", atLeast: "1.0.0" } }),
		);
		const suite = staged("npm:b@^1", "1.4.0", manifest("acme.b", "1.4.0", {}), manifest("acme.b2", "1.4.0", {}));
		const world = pi({ stages: [suite] });
		assert.deepEqual(brought(await installOf(asked, world)), ["add npm:b@^1"]);
	});
});

describe("what can't be brought refuses the whole install", () => {
	/** Asks for acme.a requiring acme.b by `from`. */
	const needing = (from: Needs[string]) => one("a", "1.0.0", { "acme.b": from });
	const atLeast = { source: "npm:b", atLeast: "2.0.0" };

	it("two plugins naming different sources for one missing plugin, before either is fetched", async () => {
		const asked = staged(
			"npm:asked",
			"1.0.0",
			manifest("acme.x", "1.0.0", { "acme.b": "npm:b" }),
			manifest("acme.y", "1.0.0", { "acme.b": "npm:b-fork" }),
		);
		const world = pi({ stages: [one("b", "1.0.0")] });
		assert.equal(
			await refusalOf(asked, world),
			"acme.b would come from npm:b (acme.x) and from npm:b-fork (acme.y): install the one you want first",
		);
		assert.deepEqual(world.asked, []);
	});

	it("a plugin brought along naming another source for one brought already", async () => {
		const world = pi({
			stages: [one("b", "1.0.0", { "acme.c": "npm:c" }), one("c", "1.0.0", { "acme.b": "npm:b-fork" })],
		});
		assert.equal(
			await refusalOf(needing("npm:b"), world),
			"acme.b would come from npm:b and from npm:b-fork (acme.c): install the one you want first",
		);
		assert.equal(world.discarded.length, 3, "every copy goes");
	});

	it("a source whose plugin has another name than the one asked for", async () => {
		const world = pi({ stages: [staged("npm:b", "1.0.0", manifest("acme.other", "1.0.0", {}))] });
		assert.equal(await refusalOf(needing("npm:b"), world), "npm:b doesn't hold acme.b, which acme.a requires");
		assert.equal(world.discarded.length, 2);
	});

	it("a source that can't be staged, in its own words with who needs it", async () => {
		assert.equal(await refusalOf(needing("npm:b"), pi({})), "acme.b, which acme.a requires: npm:b: offline");
	});

	it("a name the device policy denies, before its source is asked", async () => {
		const world = pi({ switches: { "acme.b": DENIED }, stages: [one("b", "1.0.0")] });
		assert.equal(
			await refusalOf(needing("npm:b"), world),
			"acme.b, which acme.a requires, is denied by the device policy",
		);
		assert.deepEqual(world.asked, []);
	});

	it("a source listed already that doesn't give the plugin", async () => {
		assert.equal(
			await refusalOf(needing("npm:b"), pi({ listed: ["npm:b"] })),
			"npm:b is a plugin source already, but acme.b, which acme.a requires, isn't here: update or retry it first",
		);
	});

	it("a source that gives a version too old", async () => {
		assert.equal(
			await refusalOf(needing(atLeast), pi({ stages: [one("b", "1.9.0")] })),
			"acme.a needs acme.b 2.0.0 or newer; npm:b has 1.9.0",
		);
	});

	it("one here too old whose newest is too old as well, or no longer has the plugin", async () => {
		const here = { "acme.b": { version: "1.0.0", source: "npm:b" } };
		assert.equal(
			await refusalOf(needing(atLeast), pi({ here, stages: [one("b", "1.9.0")] })),
			"acme.a needs acme.b 2.0.0 or newer; npm:b has 1.9.0",
		);
		const gone = staged("npm:b", "2.0.0", manifest("acme.renamed", "2.0.0", {}));
		assert.equal(
			await refusalOf(needing(atLeast), pi({ here, stages: [gone] })),
			"npm:b doesn't hold acme.b, which acme.a requires",
		);
	});

	it("one here too old that no install can update, saying where it is", async () => {
		const said = async (here: Here) => refusalOf(needing(atLeast), pi({ here: { "acme.b": here } }));
		const needs = "acme.a needs acme.b 2.0.0 or newer; 1.0.0 is here,";
		const version = "1.0.0";
		assert.equal(await said({ version }), `${needs} in /plugins/acme.b: update it there first`);
		assert.equal(await said({ version, origin: "earendil" }), `${needs} as this Pi Roam ships it`);
		const source = "npm:b";
		assert.equal(
			await said({ version, source, view: { pinned: true } }),
			`${needs} from npm:b, which is pinned: remove it, then install a newer version (its data stays)`,
		);
		assert.equal(
			await said({ version, source, view: { layer: "admin" } }),
			`${needs} from npm:b, which the device policy lists`,
		);
		assert.equal(
			await said({ version, source, view: { spec: { kind: "dir", path: "/code/b" } } }),
			`${needs} from npm:b: update it there first`,
		);
		assert.equal(
			await said({ version, source, view: { mayRun: undefined } }),
			`${needs} from npm:b, which isn't settled: retry it first`,
		);
	});

	it("a chain of sources without end", async () => {
		const chain = Array.from({ length: 40 }, (_, at) =>
			one(`p${at}`, "1.0.0", { [`acme.p${at + 1}`]: `npm:p${at + 1}` }),
		);
		const world = pi({ stages: chain });
		assert.equal(await refusalOf(chain[0]!, world), "npm:p0 requires more than 32 other plugin sources");
		assert.equal(world.discarded.length, 33);
	});

	it("one source asked for at versions that don't fit each other, before it is fetched and once it is", async () => {
		const b = (version: string, request: string) => staged(request, version, manifest("acme.b", version, {}));
		const said = async (first: string, second: string) => {
			const asked = staged(
				"npm:asked",
				"1.0.0",
				manifest("acme.x", "1.0.0", { "acme.b": first }),
				manifest("acme.y", "1.0.0", { "acme.b": second }),
			);
			const world = pi({ stages: [b("1.9.0", first)] });
			const why = await refusalOf(asked, world);
			return { why, fetched: world.asked.length };
		};
		assert.deepEqual(await said("npm:b@1.0.0", "npm:b@2.0.0"), {
			why: "one source is asked for as npm:b@1.0.0 (acme.x) and as npm:b@2.0.0 (acme.y): install the one you want first",
			fetched: 0,
		});
		assert.equal((await said("npm:b@^1", "npm:b@^2")).fetched, 0);
		assert.equal((await said("npm:b@next", "npm:b@beta")).fetched, 0);
		assert.equal((await said("git:g.test/b@v1", "git:g.test/b@main")).fetched, 0);
		// They overlap, but what the first resolves to isn't in the second.
		assert.deepEqual(await said("npm:b@>=1 <3", "npm:b@>=2 <4"), {
			why: "one source is asked for as npm:b@>=1 <3 and as npm:b@>=2 <4 (acme.y): install the one you want first",
			fetched: 1,
		});
		// Asked for by a plugin that came along, once the source is staged.
		const world = pi({
			stages: [b("1.9.0", "npm:b@1.9.0"), one("c", "1.0.0", { "acme.b": "npm:b@2.0.0" })],
		});
		const asked = one("a", "1.0.0", { "acme.b": "npm:b@1.9.0", "acme.c": "npm:c" });
		assert.match(await refusalOf(asked, world), /asked for as npm:b@1\.9\.0 and as npm:b@2\.0\.0 \(acme\.c\)/);
	});

	it("one that is here but gone, older or newer on disk since the last Apply", async () => {
		const why = "acme.b, which acme.a requires, changed on disk since the last Apply: apply it, then look again";
		// The last: new enough on disk, and never applied.
		for (const [version, found] of [
			["2.0.0", null],
			["2.0.0", "1.0.0"],
			["1.0.0", "2.0.0"],
		] as const) {
			const world = pi({ here: { "acme.b": { version, found } } });
			assert.equal(await refusalOf(needing(atLeast), world), why);
		}
	});

	it("one a lock keeps off, wherever it is: here, staged with what was asked for, or in pi.json's off", async () => {
		const why = "acme.b, which acme.a requires, is denied by the device policy";
		const switches = { "acme.b": DENIED };
		assert.equal(await refusalOf(needing("npm:b"), pi({ switches, here: { "acme.b": { version: "1.0.0" } } })), why);
		const both = staged(
			"npm:both",
			"1.0.0",
			manifest("acme.a", "1.0.0", { "acme.b": "npm:b" }),
			manifest("acme.b", "1.0.0", {}),
		);
		assert.equal(await refusalOf(both, pi({ switches })), why);
		const off: PluginSwitch = {
			kind: "locked",
			on: false,
			by: { kind: "file", origin: { kind: "file", path: "/pi/pi.json" } },
		};
		assert.equal(
			await refusalOf(needing("npm:b"), pi({ switches: { "acme.b": off } })),
			"acme.b, which acme.a requires, is turned off in /pi/pi.json",
		);
	});

	it("the candidate check of all of it together", async () => {
		const world = pi({ stages: [one("b", "1.0.0")], refusal: "npm:b: acme.b is also claimed by /x" });
		assert.equal(await refusalOf(needing("npm:b"), world), "npm:b: acme.b is also claimed by /x");
	});

	it("discards every copy when staging one throws (its caller left)", async () => {
		const world = pi({ stages: [one("b", "1.0.0", { "acme.c": "npm:c" })] });
		const { stage } = world.staging;
		const leaving: InstallStaging = {
			...world.staging,
			stage: (request, ctx) => (request === "npm:c" ? Promise.reject(new Error("left")) : stage(request, ctx)),
		};
		await assert.rejects(stageInstall(needing("npm:b"), leaving, context), /left/);
		assert.equal(world.discarded.length, 2);
	});
});

describe("what the person should know of it", () => {
	it("a plugin beside a required one that stays off, one that comes on again, and what an update takes away", async () => {
		const asked = one("a", "1.0.0", {
			"acme.b": "npm:b",
			"acme.c": { source: "npm:c", atLeast: "2.0.0" },
		});
		const world = pi({
			here: {
				"acme.c": { version: "1.0.0", source: "npm:c" },
				"acme.gone": { version: "1.0.0", source: "npm:c", off: true },
			},
			stages: [
				staged(
					"npm:b",
					"1.0.0",
					manifest("acme.b", "1.0.0", { "acme.gone": null }),
					manifest("acme.b2", "1.0.0", {}),
				),
				staged("npm:c", "2.0.0", manifest("acme.c", "2.0.0", {}), manifest("acme.c2", "2.0.0", {})),
			],
			switches: { "acme.b2": DENIED, "acme.c2": DENIED, "acme.b": { kind: "free", on: false, from: "app" } },
		});
		const install = await installOf(asked, world);
		assert.deepEqual(install.notes, [
			"acme.b was turned off here before: turned on with this install",
			"acme.b2 is denied by the device policy: it stays off",
			"acme.c2 is denied by the device policy: it stays off",
			"npm:c no longer holds acme.gone: removed with its update",
		]);
		assert.deepEqual(install.offered, [], "nothing to turn on of what goes");
	});
});

describe("ending early", () => {
	// Astra 8, ERNDL-2015: the walk went on to the last source with nobody waiting for it.
	it("fetches nothing more once its caller left, and discards what it had", async () => {
		const world = pi({ stages: [one("b", "1.0.0", { "acme.c": "npm:c" }), one("c", "1.0.0")] });
		const caller = withCancel(context);
		const staging: InstallStaging = {
			...world.staging,
			stage: async (request, ctx) => {
				const result = await world.staging.stage(request, ctx);
				caller.cancel(new Error("left"));
				return result;
			},
		};
		await assert.rejects(stageInstall(one("a", "1.0.0", { "acme.b": "npm:b" }), staging, caller.context), /left/);
		assert.deepEqual(world.asked, ["npm:b"]);
		assert.equal(world.discarded.length, 2);
	});

	it("fails at its one deadline, whichever source it waits for", async () => {
		const world = pi({});
		const staging: InstallStaging = {
			...world.staging,
			within: 1,
			stage: (_request, ctx) =>
				new Promise((_resolve, reject) => {
					const signal = ctx.abortSignal!;
					signal.addEventListener("abort", () => reject(signal.reason));
					// Keeps the process waiting for the deadline's own timer, which doesn't.
					const waiting = setInterval(() => signal.aborted && clearInterval(waiting), 1);
				}),
		};
		const result = await stageInstall(one("a", "1.0.0", { "acme.b": "npm:b" }), staging, context);
		assert.deepEqual(result, {
			kind: "failed",
			why: "npm:a: fetching all it requires took longer than 0 minutes",
		});
		assert.equal(world.discarded.length, 1);
	});
});

describe("cleaning up", () => {
	// Astra 9, ERNDL-2015: the copies after the one that failed were left, and its error replaced the reason.
	it("tries every copy once, and keeps the reason when one can't be deleted", async () => {
		const world = pi({ stages: [one("b", "1.0.0", { "acme.c": "npm:c" })] });
		const seen: string[] = [];
		const asked = one("a", "1.0.0", { "acme.b": "npm:b" });
		const staging: InstallStaging = {
			...world.staging,
			discard: async (staged) => {
				seen.push(staged.source);
				if (staged === asked) throw new Error("EBUSY");
			},
		};
		const result = await stageInstall(asked, staging, context);
		assert.deepEqual(result, { kind: "failed", why: "acme.c, which acme.b requires: npm:c: offline" });
		assert.deepEqual(seen, ["npm:a", "npm:b"]);
	});
});

describe("changedSince", () => {
	const asked = one("a", "1.0.0", { "acme.b": { source: "npm:b", atLeast: "1.0.0" }, "acme.c": null });

	it("says nothing while what was shown holds, and that a plugin counted on went, got older or was switched", async () => {
		const here = { "acme.b": { version: "1.0.0" }, "acme.c": { version: "1.0.0" } };
		const install = await installOf(asked, pi({ here }));
		assert.equal(changedSince(install, pi({ here }).now), undefined);
		const again = "npm:a: the plugins it requires changed since you looked: look it up again";
		assert.equal(changedSince(install, pi({ here: { "acme.c": here["acme.c"] } }).now), again);
		assert.match(
			changedSince(install, pi({ here: { ...here, "acme.b": { version: "0.9.0" } } }).now) ?? "",
			/0\.9\.0 is here/,
		);
		const off = { ...here, "acme.c": { version: "1.0.0", off: true as const } };
		assert.equal(
			changedSince(install, pi({ here: off }).now),
			"npm:a: the plugins it requires were switched since you looked: look it up again",
		);
	});

	it("says so too when only what a switch it commits rests on changed", async () => {
		const needing = one("a", "1.0.0", { "acme.d": "npm:d" });
		const world = (from: "default" | "app") =>
			pi({ stages: [one("d", "1.0.0")], switches: { "acme.d": { kind: "free", on: false, from } } });
		const install = await installOf(needing, world("default"));
		assert.deepEqual(install.switches, [{ plugin: "acme.d", on: true, stored: null }]);
		assert.equal(changedSince(install, world("default").now), undefined);
		assert.match(changedSince(install, world("app").now) ?? "", /were switched since you looked/);
	});

	it("takes a name without a source as it always did: gone since, the install goes on", async () => {
		const here = { "acme.b": { version: "1.0.0" }, "acme.c": { version: "1.0.0" } };
		const install = await installOf(asked, pi({ here }));
		assert.equal(changedSince(install, pi({ here: { "acme.b": here["acme.b"] } }).now), undefined);
	});
});
