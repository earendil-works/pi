// The admin's plugins section (`src/plugin-policy.ts`, target §21 "Device policy over plugins"): the section is closed,
// so a key it doesn't take (the Pi's own `on`, `off`, `updateChecks`, a typo) is a schema error that refuses the start.
// Its compile refuses, with each problem's pointer and file, what can't apply (a bad name, source or pattern, an admin
// folder that is missing or not the admin's alone, a name both required and denied, a deny of a plugin Pi needs); each
// field names the file that set it. `admitsSource` matches a source's key only. `policyChange` says what a restart
// would change, and `policyReport` reports every field for each generation.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import {
	type ConfigSource,
	checkValue,
	BACKGROUND_CONTEXT as context,
	type PluginName,
	type PluginSourceKey,
} from "@earendil-works/pi-roam/v1";
import { ADMIN_HINTS, AdminPluginsSection } from "../src/config/pi-config.ts";
import type { AdminPlaces } from "../src/config/places.ts";
import {
	admitsSource,
	NO_PLUGIN_POLICY,
	type PluginPolicy,
	type PluginsConfigState,
	PolicyRefused,
	pluginPolicyOf,
	policyChange,
	policyReport,
} from "../src/plugin-policy.ts";

describe("AdminPluginsSection", () => {
	it("takes every field of Acme's section", () => {
		const acme = {
			ownFolder: false,
			sources: ["/opt/acme/pi-plugins", "npm:@acme/tools@2.1.0"],
			allowSources: [{ npm: "@acme/*" }, { git: "github.com/acme/*" }, { folder: "/opt/acme" }],
			required: ["acme.tools"],
			deny: ["pi.ssh"],
		};
		assert.equal(checkValue(AdminPluginsSection, acme), undefined);
		assert.equal(checkValue(AdminPluginsSection, {}), undefined);
	});

	it("refuses a key it doesn't take", () => {
		assert.notEqual(checkValue(AdminPluginsSection, { deny: [], denied: [] }), undefined);
	});

	it("takes an allowSources entry only as one tagged pattern", () => {
		assert.equal(checkValue(AdminPluginsSection, { allowSources: [] }), undefined);
		for (const entry of ["@acme/*", { npm: "@acme/*", git: "github.com/acme/*" }, { url: "https://acme" }, {}]) {
			assert.notEqual(checkValue(AdminPluginsSection, { allowSources: [entry] }), undefined, JSON.stringify(entry));
		}
	});

	it("refuses every key that carries a hint", () => {
		const hinted = Object.keys(ADMIN_HINTS).filter((pointer) => pointer.startsWith("/plugins/"));
		assert.deepEqual(hinted, ["/plugins/on", "/plugins/off", "/plugins/updateChecks"]);
		for (const pointer of hinted) {
			const key = pointer.slice("/plugins/".length);
			assert.notEqual(checkValue(AdminPluginsSection, { [key]: key === "updateChecks" ? false : [] }), undefined);
		}
	});
});

/** A folder of admin files and folders, owned by this test's user (who stands in for root). */
let admin: string;

/** The test's places: its user and root may own the admin's elements; no group but its own may write them. */
let places: AdminPlaces;

const HOME = "/home/ana";

before(async () => {
	admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	await mkdir(join(admin, "pi.d"));
	await mkdir(join(admin, "plugins", "acme-tools"), { recursive: true });
	await writeFile(join(admin, "plugins", "acme-tools", "package.json"), "{}");
	await mkdir(join(admin, "one-repo"));
	await writeFile(join(admin, "one-repo", "package.json"), "{}");
	await mkdir(join(admin, "empty"));
	const uid = process.getuid?.() ?? 0;
	const gid = process.getgid?.() ?? 0;
	places = {
		kind: "system",
		folder: admin,
		store: { kind: "none" },
		rules: { kind: "posix", owners: [0, uid], groups: [0, gid] },
	};
});

after(async () => {
	await rm(admin, { recursive: true, force: true });
});

const file = (name: string): ConfigSource => ({ kind: "file", path: join(admin, name) });

/** pi.json's state with the admin layer read from `sources` (each a file and its plugins section), generation `g`. */
function stateOf(
	sources: readonly { readonly source: ConfigSource; readonly plugins: AdminPluginsSection }[],
	generation = 1,
): PluginsConfigState {
	const reads = sources.map(({ source, plugins }) => ({ source, value: { plugins }, kept: false }));
	const merged: AdminPluginsSection = Object.assign({}, ...sources.map(({ plugins }) => plugins));
	return {
		name: "pi.json",
		generation,
		layers: {
			admin:
				sources.length === 0 ? { kind: "absent" } : { kind: "read", value: { plugins: merged }, sources: reads },
			pi: { kind: "absent" },
		},
		problems: [],
	};
}

async function refusal(plugins: AdminPluginsSection, source = file("pi.json")): Promise<readonly string[]> {
	try {
		await pluginPolicyOf(stateOf([{ source, plugins }]), places, HOME, context);
	} catch (error) {
		assert.ok(error instanceof PolicyRefused);
		return error.problems.map((problem) => `${problem.at}: ${problem.text}`);
	}
	assert.fail("not refused");
}

describe("pluginPolicyOf", () => {
	it("gives no policy without an admin file", async () => {
		assert.equal(await pluginPolicyOf(stateOf([]), places, HOME, context), NO_PLUGIN_POLICY);
	});

	it("compiles Acme's section, each field with the file that set it", async () => {
		const policy = await pluginPolicyOf(
			stateOf([
				{ source: file("pi.json"), plugins: { ownFolder: false, sources: ["./plugins"] } },
				{ source: file("pi.d/50-deny.json"), plugins: { deny: ["pi.ssh"], required: ["acme.tools"] } },
			]),
			places,
			HOME,
			context,
		);
		assert.deepEqual(policy.ownFolder, { on: false, origin: file("pi.json") });
		assert.deepEqual(policy.sources.specs, [
			{
				spec: { kind: "dir", path: join(admin, "plugins") },
				request: `dir:${join(admin, "plugins")}`,
				label: join(admin, "plugins"),
				folder: "repositories",
			},
		]);
		assert.deepEqual(policy.deny, { names: new Set(["pi.ssh"]), origin: file("pi.d/50-deny.json") });
		assert.deepEqual(policy.required, { names: new Set(["acme.tools"]), origin: file("pi.d/50-deny.json") });
		assert.equal(policy.allowSources, undefined);
	});

	it("resolves a relative folder from its declaring file, and makes it real", async () => {
		await symlink(join(admin, "plugins"), join(admin, "pi.d", "linked"));
		const policy = await pluginPolicyOf(
			stateOf([{ source: file("pi.d/10.json"), plugins: { sources: ["./linked"] } }]),
			places,
			HOME,
			context,
		);
		assert.deepEqual(policy.sources.specs, [
			{
				spec: { kind: "dir", path: join(admin, "plugins") },
				request: `dir:${join(admin, "plugins")}`,
				label: join(admin, "plugins"),
				folder: "repositories",
			},
		]);
	});

	// The plugin sources' start installs these before discovery: they are listed, never refused here.
	it("lists a source the plugin sources install: npm, git, one repository's folder", async () => {
		const policy = await pluginPolicyOf(
			stateOf([
				{
					source: file("pi.json"),
					plugins: { sources: ["npm:@acme/tools", "git:github.com/acme/suite@v3", join(admin, "one-repo")] },
				},
			]),
			places,
			HOME,
			context,
		);
		assert.deepEqual(
			policy.sources.specs.map(({ request, folder }) => ({ request, folder })),
			[
				{ request: "npm:@acme/tools", folder: undefined },
				{ request: "git:https://github.com/acme/suite@v3", folder: undefined },
				{ request: `dir:${join(admin, "one-repo")}`, folder: "repository" },
			],
		);
	});

	it("accepts a legal deny name that matches no plugin", async () => {
		const policy = await pluginPolicyOf(
			stateOf([{ source: file("pi.json"), plugins: { deny: ["acme.nothing"] } }]),
			places,
			HOME,
			context,
		);
		assert.deepEqual([...policy.deny.names], ["acme.nothing"]);
	});

	it("refuses a name the manifest's rule refuses", async () => {
		const [problem] = await refusal({ required: ["Acme Tools"] });
		assert.match(problem!, /^\/plugins\/required\/0: /);
	});

	// Astra, W1 review: a source that doesn't parse was refused in the parser's words, which quote it.
	it("refuses a source it can't parse without its text, and a relative folder from the registry", async () => {
		assert.deepEqual(await refusal({ sources: ["not-for-display"] }), [
			"/plugins/sources/0: no plugin source: write npm:<package>, git:<host>/<path>, a git URL or a folder",
		]);
		const registry: ConfigSource = { kind: "registry", key: "HKLM\\SOFTWARE\\Policies\\Pi", value: "Policy" };
		assert.match((await refusal({ sources: ["/opt/acme"] }, registry))[0]!, /ERNDL-1059/);
	});

	it("refuses one key listed with two requests", async () => {
		const problems = await refusal({ sources: ["npm:@acme/tools@2.1.0", "npm:@acme/tools@2.2.0"] });
		assert.deepEqual(problems, ["/plugins/sources/1: npm:@acme/tools@2.2.0 is listed twice with different requests"]);
	});

	it("refuses an admin folder that is missing, no folder, or holds no repository", async () => {
		assert.match((await refusal({ sources: [join(admin, "gone")] }))[0]!, /is missing/);
		assert.match((await refusal({ sources: [join(admin, "one-repo", "package.json")] }))[0]!, /is no folder/);
		assert.match((await refusal({ sources: [join(admin, "empty")] }))[0]!, /holds no plugin repository/);
	});

	it("refuses an admin folder others may write, or another owner's", async () => {
		await chmod(join(admin, "empty"), 0o777);
		await writeFile(join(admin, "empty", "package.json"), "{}");
		assert.match((await refusal({ sources: [join(admin, "empty")] }))[0]!, /others may write it/);
		await chmod(join(admin, "empty"), 0o755);
		const strict: AdminPlaces = { ...places, rules: { kind: "posix", owners: [0], groups: [0] } } as AdminPlaces;
		await assert.rejects(
			pluginPolicyOf(
				stateOf([{ source: file("pi.json"), plugins: { sources: [join(admin, "empty")] } }]),
				strict,
				HOME,
				context,
			),
			// Under /tmp (sticky, others write) the first element refused is the temporary folder, held by a user not root.
			(error: PolicyRefused) => /not owned by root|may write it/.test(error.problems[0]!.text),
		);
	});

	it("refuses each bad pattern kind", async () => {
		const problems = await refusal({
			allowSources: [
				{ npm: "@Acme/*" },
				{ git: "/acme/*" },
				{ git: "github.com//x" },
				{ folder: "opt/acme" },
				{ folder: join(admin, "gone") },
			],
		});
		assert.deepEqual(
			problems.map((problem) => problem.split(":")[0]),
			[0, 1, 2, 3, 4].map((index) => `/plugins/allowSources/${index}`),
		);
	});

	// Astra, final review: a pattern part npm's names can't have passed; a bad pattern's text was quoted back.
	it("takes an npm pattern only in npm's name grammar, and refuses a bad pattern without its text", async () => {
		assert.match((await refusal({ allowSources: [{ npm: "-team" }] }))[0]!, /^\/plugins\/allowSources\/0: /);
		const [problem] = await refusal({ allowSources: [{ git: "https://example.test/not-for-display" }] });
		assert.doesNotMatch(problem!, /not-for-display/);
	});

	it("refuses a name both required and denied", async () => {
		assert.deepEqual(await refusal({ required: ["acme.tools"], deny: ["pi.ssh", "acme.tools"] }), [
			"/plugins/deny/1: acme.tools is both required and denied",
		]);
	});

	it("refuses a deny of a plugin the base keeps always on", async () => {
		assert.deepEqual(await refusal({ deny: ["pi.ssh", "pi.backup"] }), [
			"/plugins/deny/1: pi.backup can't be denied: backups need it",
		]);
	});
});

const policyWith = async (plugins: AdminPluginsSection): Promise<PluginPolicy> =>
	pluginPolicyOf(stateOf([{ source: file("pi.json"), plugins }]), places, HOME, context);

const key = (text: string) => text as PluginSourceKey;

describe("admitsSource", () => {
	it("admits every source without allowSources, none with []", async () => {
		assert.equal(admitsSource(NO_PLUGIN_POLICY, key("npm:@x/y")).kind, "admitted");
		const none = admitsSource(await policyWith({ allowSources: [] }), key("npm:@x/y"));
		assert.deepEqual(none, { kind: "refused", why: `Not allowed by device policy (${join(admin, "pi.json")})` });
	});

	it("matches npm scopes and names by part", async () => {
		const policy = await policyWith({ allowSources: [{ npm: "@acme/*" }, { npm: "polls" }] });
		assert.equal(admitsSource(policy, key("npm:@acme/tools")).kind, "admitted");
		assert.equal(admitsSource(policy, key("npm:polls")).kind, "admitted");
		assert.equal(admitsSource(policy, key("npm:@acme2/tools")).kind, "refused", "@acme/* admits no other scope");
		assert.equal(admitsSource(policy, key("npm:@x/polls")).kind, "refused");
	});

	it("matches git by host (and port when given), then segment by segment", async () => {
		const policy = await policyWith({ allowSources: [{ git: "GitHub.com/acme/*" }, { git: "git.acme:2222/tools" }] });
		// https://github.com/acme/suite.git, git@github.com:acme/suite and git:github.com/acme/suite have one key.
		assert.equal(admitsSource(policy, key("git:github.com/acme/suite")).kind, "admitted");
		assert.equal(admitsSource(policy, key("git:github.com:8443/acme/suite")).kind, "admitted");
		assert.equal(admitsSource(policy, key("git:github.com/acme/suite/inner")).kind, "refused");
		assert.equal(admitsSource(policy, key("git:git.acme:2222/tools")).kind, "admitted");
		assert.equal(admitsSource(policy, key("git:git.acme/tools")).kind, "refused");
	});

	it("refuses an owner's folder while the owner's folders aren't loaded, unless allowSources admits it", async () => {
		const off = await policyWith({ ownFolder: false });
		assert.deepEqual(admitsSource(off, key("dir:/home/ana/code/mine")), {
			kind: "refused",
			why: `Your folders aren't loaded: set by device policy (${join(admin, "pi.json")})`,
		});
		assert.equal(admitsSource(off, key("npm:@acme/tools")).kind, "admitted", "npm and git: as without the rule");
		const allowed = await policyWith({ ownFolder: false, allowSources: [{ folder: join(admin, "plugins") }] });
		assert.equal(admitsSource(allowed, key(`dir:${join(admin, "plugins", "x")}`)).kind, "admitted");
		const none = await policyWith({ ownFolder: false, allowSources: [] });
		assert.equal(admitsSource(none, key("npm:@acme/tools")).kind, "refused", "[] admits nothing at all");
	});

	it("matches a folder and below, by real path", async () => {
		const policy = await policyWith({ allowSources: [{ folder: join(admin, "plugins") }] });
		assert.equal(admitsSource(policy, key(`dir:${join(admin, "plugins")}`)).kind, "admitted");
		assert.equal(admitsSource(policy, key(`dir:${join(admin, "plugins", "acme-tools")}`)).kind, "admitted");
		assert.equal(admitsSource(policy, key(`dir:${join(admin, "plugins2")}`)).kind, "refused");
		assert.equal(admitsSource(policy, key("npm:plugins")).kind, "refused");
	});
});

describe("policyChange", () => {
	const running = () => policyWith({ deny: ["pi.ssh"] });

	it("is the same for the same section, also with only other keys changed", async () => {
		const state = stateOf([{ source: file("pi.json"), plugins: { deny: ["pi.ssh"] } }], 3);
		assert.equal((await policyChange(await running(), state, places, HOME, context)).kind, "same");
	});

	it("names the changed fields and the files that set them", async () => {
		const state = stateOf([
			{ source: file("pi.json"), plugins: { deny: ["pi.ssh"] } },
			{ source: file("pi.d/50-ports.json"), plugins: { deny: ["pi.ssh", "pi.ports"] } },
		]);
		const change = await policyChange(await running(), state, places, HOME, context);
		assert.deepEqual(
			change.kind === "changed" && [change.fields, change.origins],
			[["deny"], [join(admin, "pi.d/50-ports.json")]],
			"the changed field and the file that set it",
		);
	});

	// Astra, W1 review: a pattern written twice hid a pattern added beside it.
	it("compares patterns as a set: one written twice is one, a new one beside it a change", async () => {
		const twice = await policyWith({ allowSources: [{ npm: "a" }, { npm: "a" }] });
		assert.equal(twice.allowSources?.patterns.length, 1);
		const state = stateOf([{ source: file("pi.json"), plugins: { allowSources: [{ npm: "a" }, { npm: "b" }] } }]);
		assert.equal((await policyChange(twice, state, places, HOME, context)).kind, "changed");
	});

	it("is a change when the same value moves to another file", async () => {
		const state = stateOf([{ source: file("pi.d/10.json"), plugins: { deny: ["pi.ssh"] } }]);
		assert.equal((await policyChange(await running(), state, places, HOME, context)).kind, "changed");
	});

	it("is invalid for a contradiction, a source held at its last good content, or an unreadable layer, then repaired", async () => {
		const bad = stateOf([{ source: file("pi.json"), plugins: { deny: ["pi.ssh"], required: ["pi.ssh"] } }]);
		const invalid = await policyChange(await running(), bad, places, HOME, context);
		assert.equal(invalid.kind, "invalid");
		const held = stateOf([{ source: file("pi.json"), plugins: { deny: ["pi.ssh"] } }]);
		const problem = {
			layer: "admin",
			source: file("pi.json"),
			kind: "syntax",
			text: "expected ,",
			applied: "last-good",
		} as const;
		assert.equal(
			(await policyChange(await running(), { ...held, problems: [problem] }, places, HOME, context)).kind,
			"invalid",
		);
		const unreadable = {
			...held,
			layers: { ...held.layers, admin: { kind: "unreadable", problems: [problem] } as const },
		};
		assert.equal((await policyChange(await running(), unreadable, places, HOME, context)).kind, "invalid");
		assert.equal((await policyChange(await running(), held, places, HOME, context)).kind, "same");
	});
});

describe("policyReport", () => {
	const listed = { has: (name: PluginName) => name === "pi.ssh" };

	it("reports every field in force as applied, and a deny name that matches no plugin", async () => {
		const state = stateOf(
			[{ source: file("pi.json"), plugins: { ownFolder: false, deny: ["pi.ssh", "acme.gone"] } }],
			1,
		);
		const policy = await pluginPolicyOf(state, places, HOME, context);
		const report = policyReport(policy, state, await policyChange(policy, state, places, HOME, context), listed);
		assert.equal(report.generation, 1);
		assert.equal(report.reporter, "pi.plugin-policy");
		assert.deepEqual(
			report.entries.map((entry) => [entry.at, entry.status, entry.effective]),
			[
				["/plugins/ownFolder", "applied", false],
				["/plugins/deny", "applied", ["pi.ssh", "acme.gone"]],
				["/plugins/deny/1", "not-applied", undefined],
			],
		);
	});

	it("reports a pending field as next-start with what runs and what the file says", async () => {
		const policy = await policyWith({ deny: ["pi.ssh"] });
		const state = stateOf([{ source: file("pi.json"), plugins: { deny: ["pi.ssh", "pi.ports"] } }], 2);
		const report = policyReport(policy, state, await policyChange(policy, state, places, HOME, context), listed);
		assert.deepEqual(report.entries, [
			{
				at: "/plugins/deny",
				layer: "admin",
				status: "next-start",
				effective: ["pi.ssh", "pi.ports"],
				running: ["pi.ssh"],
				text: "changed in the file: applies at the next start",
			},
		]);
	});

	it("reports the removal of the last admin file until a restart, and nothing after it", async () => {
		const policy = await policyWith({ ownFolder: false });
		const gone = stateOf([], 4);
		const change = await policyChange(policy, gone, places, HOME, context);
		assert.deepEqual(
			policyReport(policy, gone, change, listed).entries.map((entry) => [
				entry.at,
				entry.status,
				entry.running,
				entry.effective,
			]),
			[["/plugins/ownFolder", "next-start", false, true]],
		);
		const restarted = policyReport(
			NO_PLUGIN_POLICY,
			gone,
			await policyChange(NO_PLUGIN_POLICY, gone, places, HOME, context),
			listed,
		);
		assert.deepEqual(restarted.entries, []);
	});

	// Astra, W1 review: no limit and none allowed were both shown as an empty list.
	it("says which side admits every source when allowSources comes or goes", async () => {
		const state = stateOf([{ source: file("pi.json"), plugins: { allowSources: [] } }], 6);
		const report = policyReport(
			NO_PLUGIN_POLICY,
			state,
			await policyChange(NO_PLUGIN_POLICY, state, places, HOME, context),
			listed,
		);
		assert.deepEqual(report.entries, [
			{
				at: "/plugins/allowSources",
				layer: "admin",
				status: "next-start",
				effective: [],
				text: "changed in the file: applies at the next start (now: any source)",
			},
		]);
	});

	// Astra, final review: "any source" was said of a policy that refuses the owner's folders.
	it("says what no allowSources admits under ownFolder: false", async () => {
		const running = await policyWith({ ownFolder: false });
		const state = stateOf([{ source: file("pi.json"), plugins: { ownFolder: false, allowSources: [] } }], 8);
		const report = policyReport(running, state, await policyChange(running, state, places, HOME, context), listed);
		assert.equal(
			report.entries.find(({ at }) => at === "/plugins/allowSources")?.text,
			"changed in the file: applies at the next start (now: any source but the owner's folders)",
		);
	});

	// Astra, final review: a pending edit of deny hid a denied name in force that matches no plugin.
	it("reports a denied name in force that matches no plugin while deny's edit is pending, at its index now", async () => {
		const running = await policyWith({ deny: ["acme.gone"] });
		const state = stateOf([{ source: file("pi.json"), plugins: { deny: ["acme.added", "acme.gone"] } }], 9);
		const report = policyReport(running, state, await policyChange(running, state, places, HOME, context), listed);
		assert.deepEqual(
			report.entries.map(({ at, status }) => [at, status]),
			[
				["/plugins/deny", "next-start"],
				["/plugins/deny/1", "not-applied"],
			],
			"acme.added isn't in force yet: not judged",
		);
	});

	// Astra, W1 review: an empty list lost the field, and its entry.
	it("reports an empty deny or required list as set", async () => {
		const state = stateOf([{ source: file("pi.json"), plugins: { deny: [], required: [] } }], 7);
		const policy = await pluginPolicyOf(state, places, HOME, context);
		const report = policyReport(policy, state, await policyChange(policy, state, places, HOME, context), listed);
		assert.deepEqual(
			report.entries.map(({ at, status, effective }) => [at, status, effective]),
			[
				["/plugins/required", "applied", []],
				["/plugins/deny", "applied", []],
			],
		);
	});

	it("reports each problem of an invalid section at its pointer", async () => {
		const policy = await policyWith({ deny: ["pi.ssh"] });
		const state = stateOf(
			[{ source: file("pi.json"), plugins: { deny: ["pi.ssh", "Not A Name"], ownFolder: false } }],
			5,
		);
		const report = policyReport(policy, state, await policyChange(policy, state, places, HOME, context), listed);
		assert.deepEqual(
			report.entries.map((entry) => [entry.at, entry.status]),
			[
				["/plugins/deny/1", "not-applied"],
				["/plugins/ownFolder", "next-start"],
			],
		);
	});
});
