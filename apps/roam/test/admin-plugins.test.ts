// The device policy's plugins section on Pi Roam's real server (`src/plugin-policy.ts`, `src/root-set.ts`,
// `src/required-plugins.ts`, target §28):
// - `ownFolder: false` leaves the owner's plugin folders unlisted; an owner's folder linked to the device policy's own
//   folder refuses the start, naming both;
// - a denied plugin is listed, locked off with the file that denies it, whatever the Pi's own pi.json says; a denied
//   name no plugin has is reported, again once a plugin has it, and still while another name's edit is pending (through
//   an edit, a discovery and a kinds-only edit, the same through check); no
//   facet of a denied plugin runs on the server, a session's worker or the page;
// - an admin's folder of repositories loads, every plugin of it required; a required name no shipped or admin plugin
//   holds refuses the start, also when only an owner's copy has it; a required plugin's requirement is turned on (its
//   row says by whom), and denied it refuses the start with the chain;
// - an admin's one-repository folder and a git source are installed and linked by the plugin sources' start before
//   discovery, required and recorded as the device policy's, also under `ownFolder: false` or `allowSources: []`, which
//   gate only the owner's sources; while an edit published as the start installs is reported for the next start, the
//   policy the start compiled runs; a changed request it can't install, or whose plugins would break the set, keeps the
//   earlier copy serving; one the start can't install, with nothing earlier serving, refuses the start; its folder
//   gone, the next apply is refused by name while the set that runs stays, and the folder back, accepted;
// - an owner's source the device policy no longer admits keeps its link, record and switch but runs nowhere (after a
//   restart and an Apply), runs as its switch says once admitted again, and satisfies no requirement: an admin's update
//   needing it is put back at the start and refused live;
// - a discovery problem is its listing's, never its path's: a broken device policy's source (a bad package.json at its
//   link's target, a missing entry at its lexical path) refuses the start by its source, a broken owner's one is only
//   shown; an owner's folder named like the device policy's link is the owner's duplicate, the source loading; an
//   owner's folder source aliasing the device policy's folder is refused, and one installed before it is the owner's
//   problem, in the sources root, the device policy's plugin loading;
// - a bad folder in an admin's folder of repositories refuses the start naming the source and file; a restart is
//   refused when the device policy goes bad during its checks; the Pi's own keys and a section that can't apply refuse
//   the start, as does a test's own folder that is no plugin, and every failed start closes its config reader; the
//   last device policy file removed is reported as running until a restart.
// None of the built-ins is loaded: each case starts a server of its own, on its own files.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readlink, realpath, rename, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type PluginName, type PluginsPolicy } from "@earendil-works/pi-roam/v1";
import { type ListedState, ServerRuntime, type SourcesListing } from "@earendil-works/pi-roam/v1/server";
import { type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { ConfigReader, ConfigRefused } from "../src/config/config-reader.ts";
import { sourceDirs, UntrustedFolder } from "../src/files.ts";
import { PolicyRefused } from "../src/plugin-policy.ts";
import { SourcesBase, SourcesRefused } from "../src/plugin-sources/plugin-sources.ts";
import { RequiredRefused } from "../src/required-plugins.ts";
import {
	folders,
	followed,
	gitRepository,
	listing,
	plugin as sourcePlugin,
	sourcesOf,
	staged,
	write,
} from "./plugin-sources/sources-server.ts";
import { onlyBuiltIns } from "./support.ts";
import { eventually } from "./until.ts";

/** A folder of the case's own (real path, private), removed after it. */
async function folder(t: TestContext, prefix: string): Promise<string> {
	const dir = await realpath(await mkdtemp(join(tmpdir(), prefix)));
	t.after(() => rm(dir, { recursive: true, force: true }));
	return dir;
}

/** A facet that does nothing, for any host. */
const EMPTY_FACET =
	'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** A plugin folder `dir` named `name`, requiring `requires`, whose server facet does nothing. */
async function plugin(dir: string, name: string, requires: readonly string[] = []): Promise<void> {
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name, version: "1.0.0", title: name, description: "A test's plugin.", requires }),
	);
	await writeFile(join(dir, "server.ts"), EMPTY_FACET);
}

/** A case's Pi: its data folder (its config too: `pi.json` and the owner's `plugins/`) and its device policy's folder. */
async function pi(t: TestContext): Promise<{ readonly dataDir: string; readonly admin: string }> {
	const dataDir = join(await folder(t, "pi-roam-admin-pi-"), "data");
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
	return { dataDir, admin: await folder(t, "pi-roam-etc-pi-") };
}

/** A server over `at` with none of the built-ins, closed after the case. */
async function started(t: TestContext, at: { readonly dataDir: string; readonly admin: string }): Promise<TestServer> {
	const server = await testServer(
		{ dataDir: at.dataDir, admin: { folder: at.admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
		context,
	);
	t.after(() => server.close(context));
	return server;
}

/** The start's refusal by the required set/** The start's refusal by the required set (it must refuse): its problems. */
async function refusedStart(t: TestContext, at: { readonly dataDir: string; readonly admin: string }) {
	const error = await started(t, at).then(
		() => assert.fail("the start was refused"),
		(error: unknown) => error,
	);
	assert.ok(error instanceof RequiredRefused, String(error));
	return error.problems;
}

/** The server's runtime. */
async function runtimeOf(server: TestServer): Promise<ServerRuntime> {
	return (await server.host.registry(ServerRuntime, context)).value;
}

/** The row of the plugin named `name` now. */
async function rowOf(server: TestServer, name: string) {
	return (await runtimeOf(server)).plugins.rows().byName(name as PluginName);
}

/** Writes the device policy's `pi.json`: `plugins` its plugins section. */
async function policy(admin: string, plugins: Record<string, unknown>): Promise<void> {
	await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins }));
}

describe("the owner's plugin folders", () => {
	it("aren't listed under ownFolder: false, and the policy says so with its file", async (t) => {
		const at = await pi(t);
		await plugin(join(at.dataDir, "plugins", "mine"), "acme.mine");
		await policy(at.admin, { ownFolder: false });
		const server = await started(t, at);
		const runtime = await runtimeOf(server);
		assert.deepEqual(runtime.plugins.rows().all, [], "nothing of the owner's folder");
		const attached = await runtime.plugins.policy({ advance: () => {}, end: () => {} }, context);
		attached?.detach();
		assert.deepEqual((attached?.value as PluginsPolicy).ownFolder, { on: false, origin: join(at.admin, "pi.json") });
	});
});

describe("an owner's plugin folder that is the device policy's", () => {
	// Final review (Opus nit): the admin's plugins, listed through the owner's link too, counted as the owner's.
	it("refuses the start, naming both: their plugins could be told apart by no path", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "pi-roam-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools");
		await rm(join(at.dataDir, "plugins"), { recursive: true });
		await symlink(acme, join(at.dataDir, "plugins"));
		await policy(at.admin, { sources: [acme], required: ["acme.tools"] });
		const error = await started(t, at).then(
			() => assert.fail("the start was refused"),
			(error: unknown) => error,
		);
		assert.ok(error instanceof UntrustedFolder, String(error));
		assert.equal(error.path, join(at.dataDir, "plugins"));
		assert.match(error.reason, /same folder as the plugin root/);
	});
});

describe("deny", () => {
	it("lists a denied plugin locked off with its file, whatever the Pi's own pi.json says", async (t) => {
		const at = await pi(t);
		await plugin(join(at.dataDir, "plugins", "ssh"), "acme.ssh");
		await writeFile(join(at.dataDir, "pi.json"), JSON.stringify({ plugins: { on: ["acme.ssh"] } }));
		await policy(at.admin, { deny: ["acme.ssh"] });
		const server = await started(t, at);
		assert.deepEqual((await rowOf(server, "acme.ssh"))?.switch, {
			kind: "locked",
			on: false,
			by: { kind: "denied", origin: { kind: "file", path: join(at.admin, "pi.json") } },
		});
	});

	// Design §5: a denied plugin has no facet on the server, a session's worker or the page.
	it("runs no facet of a denied plugin on any host, the plugin beside it running on each", async (t) => {
		const at = await pi(t);
		for (const name of ["ssh", "notes"]) {
			const dir = join(at.dataDir, "plugins", name);
			await plugin(dir, `acme.${name}`);
			for (const facet of ["worker.ts", "web.ts"]) await writeFile(join(dir, facet), EMPTY_FACET);
		}
		await policy(at.admin, { deny: ["acme.ssh"] });
		const server = await started(t, at);
		// An apply builds the set of every host kind: what the server loads, a worker's start takes, the page loads.
		await server.apply(context);
		const { kinds } = await followed((await runtimeOf(server)).plugins.applied, () => true);
		const names = Object.fromEntries(
			["server", "worker", "web"].map((kind) => [kind, kinds[kind]?.map(({ name }) => name)]),
		);
		assert.deepEqual(names, { server: ["acme.notes"], worker: ["acme.notes"], web: ["acme.notes"] });
	});

	// Design §5 (Astra, carry-over review: no single case had it): generation 1 with an unmatched deny, a pending edit,
	// a discovery, a kinds-only edit: each time the complete report, as `pi-roam config` and `config check` read it.
	it("reports deny through an edit, a discovery and a kinds-only edit, the same through check", async (t) => {
		const at = await pi(t);
		const edit = (deny: readonly string[], kinds?: object) =>
			writeFile(
				join(at.admin, "pi.json"),
				JSON.stringify({ plugins: { deny }, ...(kinds === undefined ? {} : { kinds }) }),
			);
		await edit(["acme.notes"]);
		const server = await started(t, at);
		const { config } = await runtimeOf(server);
		const reported = async (expected: readonly string[]) => {
			const checked = await config.check(context);
			assert.ok(checked.checked);
			for (const files of [checked.files, await config.reports(context)]) {
				const entries = files
					.find(({ name }) => name === "pi.json")
					?.entries.filter(({ reporter }) => reporter === "pi.plugin-policy");
				assert.deepEqual(entries?.map(({ at: pointer, status }) => `${pointer} ${status}`).sort(), expected);
			}
		};
		await reported(["/plugins/deny applied", "/plugins/deny/0 not-applied"]);
		await edit(["acme.notes", "acme.extra"]);
		await reported(["/plugins/deny next-start", "/plugins/deny/0 not-applied"]);
		await plugin(join(at.dataDir, "plugins", "notes"), "acme.notes");
		await server.apply(context);
		await reported(["/plugins/deny next-start"]);
		await edit(["acme.notes", "acme.extra"], { "acme.notes.note": { make: "none" } });
		await reported(["/plugins/deny next-start"]);
	});

	// Opus, W1 review: nothing showed the report made again after an installed discovery.
	it("reports a denied name no plugin has, and again once a plugin has it", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { deny: ["acme.later"] });
		const server = await started(t, at);
		const runtime = await runtimeOf(server);
		const entries = async () =>
			(await runtime.config.reports(context))
				.find(({ name }) => name === "pi.json")
				?.entries.filter(({ reporter }) => reporter === "pi.plugin-policy")
				.map(({ at: pointer, status, text }) => [pointer, status, text]);
		await eventually(entries, (now) => now?.some(([pointer]) => pointer === "/plugins/deny/0") === true);
		await plugin(join(at.dataDir, "plugins", "later"), "acme.later");
		await server.apply(context);
		await eventually(entries, (now) => now?.some(([pointer]) => pointer === "/plugins/deny/0") === false);
		assert.deepEqual(await entries(), [["/plugins/deny", "applied", "in force"]]);
	});
});

describe("pi-roam config check", () => {
	// Astra, final review: a pending edit of deny hid a denied name in force that matches no plugin; the check passed.
	it("still reports a denied name that matches no plugin when another name is added", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { deny: ["ana.missing"] });
		const server = await started(t, at);
		const { config } = await runtimeOf(server);
		const unmatched = async () => {
			const answer = await config.check(context);
			assert.equal(answer.checked, true);
			const file = answer.files.find(({ name }) => name === "pi.json");
			return file?.entries.some(
				({ at: pointer, status }) => pointer === "/plugins/deny/0" && status === "not-applied",
			);
		};
		assert.equal(await unmatched(), true);
		await policy(at.admin, { deny: ["ana.missing", "ana.added"] });
		assert.equal(await unmatched(), true, "still, while the edit waits for a restart");
	});
});

describe("the admin's sources and required names", () => {
	it("loads an admin's folder of repositories, every plugin of it required by its source", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "pi-roam-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools");
		await policy(at.admin, { sources: [acme], required: ["acme.tools"] });
		const server = await started(t, at);
		const row = await rowOf(server, "acme.tools");
		assert.equal(row?.origin, "installed");
		assert.deepEqual(row?.switch, {
			kind: "required",
			why: { kind: "admin", origin: { kind: "file", path: join(at.admin, "pi.json") } },
		});
	});

	it("refuses the start for a required name nobody holds, and one only an owner's copy has", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { required: ["acme.tools"] });
		assert.deepEqual(await refusedStart(t, at), [
			`acme.tools (required by ${join(at.admin, "pi.json")}), which isn't installed`,
		]);
		await plugin(join(at.dataDir, "plugins", "tools"), "acme.tools");
		assert.deepEqual(
			await refusedStart(t, at),
			[`acme.tools (required by ${join(at.admin, "pi.json")}), which isn't installed`],
			"an owner's copy doesn't count",
		);
	});

	it("turns a required plugin's requirement on, by its name; denied, it refuses the start with the chain", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "pi-roam-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools", ["acme.helper"]);
		await plugin(join(at.dataDir, "plugins", "helper"), "acme.helper");
		await writeFile(join(at.dataDir, "pi.json"), JSON.stringify({ plugins: { off: ["acme.helper"] } }));
		await policy(at.admin, { sources: [acme] });
		const server = await started(t, at);
		assert.deepEqual((await rowOf(server, "acme.helper"))?.switch, {
			kind: "required",
			why: { kind: "required_by", parent: "acme.tools", seed: "acme.tools" },
		});
		await server.close(context);
		await policy(at.admin, { sources: [acme], deny: ["acme.helper"] });
		const [problem] = await refusedStart(t, at);
		assert.match(problem!, /^acme\.tools \(from .*\) requires acme\.helper, which .*pi\.json denies$/);
	});
});

describe("the admin's installed sources", () => {
	it("installs an admin's one-repository folder at the start, required, recorded as the device policy's", async (t) => {
		const at = await pi(t);
		const one = await folder(t, "pi-roam-acme-one-");
		await plugin(one, "acme.one");
		await policy(at.admin, { sources: [one] });
		const server = await started(t, at);
		const row = await rowOf(server, "acme.one");
		assert.equal(row?.origin, "installed");
		assert.equal(row?.switch?.kind, "required");
		const listed = await readyListing(server);
		assert.deepEqual(
			listed.sources.map(({ layer, case: kind, running }) => ({ layer, kind, running })),
			[{ layer: "admin", kind: "current", running: { kind: "dir", path: one } }],
		);
	});

	it("installs an admin's git source into a copy; a changed request that can't be installed keeps that copy serving", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("tools", sourcePlugin("acme.gittools"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		assert.equal((await rowOf(first, "acme.gittools"))?.origin, "installed");
		const [source] = (await readyListing(first)).sources;
		assert.deepEqual(
			[source?.layer, source?.case, source?.running?.kind === "git" ? source.running.commit : undefined],
			["admin", "current", repository.head()],
		);
		await policy(at.admin, { sources: [`${repository.source}@heads/absent`] });
		const second = await first.restart(context);
		t.after(() => second.close(context));
		assert.ok((await rowOf(second, "acme.gittools")) !== undefined, "its earlier copy serves");
	});

	// Design §5: boot g1, g2 published during a cold admin install: g1's policy runs, g2 is what the next start takes.
	// Astra, carry-over review: the edit was released unpublished, and denied no plugin there was.
	it("runs the policy the start compiled, an edit published while it installs being the next start's", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("cold", sourcePlugin("acme.cold"), temp);
		const section = (deny: readonly string[]) => ({ sources: [repository.source], deny });
		await policy(at.admin, section([]));
		await plugin(join(at.dataDir, "plugins", "other"), "acme.other");
		const booted = t.mock.method(ConfigReader.prototype, "boot");
		const reported = t.mock.method(ConfigReader.prototype, "report");
		const prepare = SourcesBase.prototype.prepare;
		let published: number | undefined;
		// The edit published as the start prepares the sources, before it installs the git source.
		t.mock.method(
			SourcesBase.prototype,
			"prepare",
			async function (this: SourcesBase, ...args: Parameters<typeof prepare>) {
				// The start's reader: the one its boot was read through.
				const reader = booted.mock.calls[0]!.this as ConfigReader;
				await policy(at.admin, section(["acme.other"]));
				await reader.reconcile(context);
				published = reader.piConfig.generation;
				return prepare.apply(this, args);
			},
		);
		const server = await started(t, at);
		const runtime = await runtimeOf(server);
		await runtime.config.check(context);
		const first = reported.mock.calls.find(({ arguments: [, report] }) => report.reporter === "pi.plugin-policy");
		assert.equal(first?.arguments[1].generation, published, "the first report is the published edit's");
		const deny = (await runtime.config.reports(context))
			.find(({ name }) => name === "pi.json")
			?.entries.find((entry) => entry.at === "/plugins/deny");
		assert.deepEqual([deny?.status, deny?.running, deny?.effective], ["next-start", [], ["acme.other"]]);
		const applied = await followed(runtime.plugins.applied, () => true);
		assert.deepEqual(
			applied.kinds.server?.map(({ name }) => name).sort(),
			["acme.cold", "acme.other"],
			"the start's policy runs: nothing denied",
		);
	});

	// Final review (Astra 1): `allowSources` gates the owner's sources, never the device policy's own.
	it("installs the device policy's own source under allowSources: [], which gates only the owner's", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("locked", sourcePlugin("acme.locked"), temp);
		await policy(at.admin, { sources: [repository.source], allowSources: [] });
		const server = await started(t, at);
		const [source] = (await readyListing(server)).sources;
		assert.deepEqual([source?.layer, source?.case], ["admin", "current"]);
		assert.ok((await rowOf(server, "acme.locked")) !== undefined);
	});

	// Final review (Opus 1): `ownFolder: false` gates the owner's folder sources, never the device policy's own.
	it("installs the device policy's own folder source under ownFolder: false, which gates only the owner's", async (t) => {
		const at = await pi(t);
		const one = await folder(t, "pi-roam-acme-one-");
		await plugin(one, "acme.one");
		await policy(at.admin, { sources: [one], ownFolder: false });
		const server = await started(t, at);
		const [source] = (await readyListing(server)).sources;
		assert.deepEqual([source?.layer, source?.case], ["admin", "current"]);
		assert.equal((await rowOf(server, "acme.one"))?.switch?.kind, "required");
	});

	it("puts back the earlier copy of a changed request whose plugins would break the set, before anything loads", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("checked", sourcePlugin("acme.checked"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		const earlier = repository.head();
		// The next commit requires a plugin nobody has: the required set refuses it.
		await repository.commit({
			"plugin.json": JSON.stringify({
				name: "acme.checked",
				version: "2.0.0",
				title: "Checked",
				description: "Checked.",
				requires: ["acme.absent"],
			}),
		});
		await policy(at.admin, { sources: [`${repository.source}@${repository.head()}`] });
		const second = await first.restart(context);
		t.after(() => second.close(context));
		const [source] = (await readyListing(second)).sources;
		assert.equal(
			source?.running?.kind === "git" ? source.running.commit : undefined,
			earlier,
			"the earlier copy serves",
		);
		assert.ok((await rowOf(second, "acme.checked")) !== undefined);
	});

	// Final review (Astra 2): an update to a commit breaking the required set committed, and every later start failed.
	it("refuses an update of the device policy's source that would break the required set: the next start runs it", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("chain", sourcePlugin("acme.chain"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		const [view] = (await readyListing(first)).sources;
		assert.ok(view?.running, "the initial source runs");
		await repository.commit({
			"plugin.json": JSON.stringify({
				name: "acme.chain",
				version: "2.0.0",
				title: "Chain",
				description: "Chain.",
				requires: ["acme.absent"],
			}),
		});
		const sources = (await runtimeOf(first)).plugins.sources;
		const next = staged(await sources.stage(view.request, undefined, context));
		const result = await sources.submit([{ kind: "update", staged: next }], context);
		assert.deepEqual(
			result.changes.map(({ outcome }) => outcome.kind),
			["refused"],
		);
		assert.match(result.changes[0]?.outcome.kind === "refused" ? result.changes[0].outcome.why : "", /acme\.absent/);
		const second = await first.restart(context);
		t.after(() => second.close(context));
		assert.deepEqual((await readyListing(second)).sources[0]?.running, view.running);
	});

	// Final review, round 2 (Astra 1 and 2): a pending update the start linked was judged once, then Retry committed
	// what the required set refuses; one that failed to load was linked again at every start.
	for (const fails of ["required", "load"] as const)
		it(`serves the earlier copy when the device policy's pending update fails the ${fails === "load" ? "load" : "required set"}, Retry keeping it pending`, async (t) => {
			const at = await pi(t);
			const { temp, clean } = folders();
			t.after(clean);
			const repository = await gitRepository(`pending-${fails}`, sourcePlugin("acme.pending"), temp);
			await policy(at.admin, { sources: [repository.source] });
			const first = await started(t, at);
			const [view] = (await readyListing(first)).sources;
			assert.ok(view?.running, "the initial source runs");
			await repository.commit(
				fails === "load"
					? {
							"server.ts":
								'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("boom"); });\n',
						}
					: sourcePlugin("acme.other", "2.0.0"),
			);
			const sources = (await runtimeOf(first)).plugins.sources;
			const next = staged(await sources.stage(view.request, undefined, context));
			// Something else holds the link's name: the flip fails, the update stays pending with its copy.
			const link = join(sourceDirs(at.dataDir).sources, view.repository);
			await unlink(link);
			await writeFile(link, "occupied");
			const result = await sources.submit([{ kind: "update", staged: next }], context);
			assert.equal(result.changes[0]?.outcome.kind, "pending");
			await first.stop(context);
			await unlink(link);
			if (fails === "load") await assert.rejects(started(t, at));
			else await policy(at.admin, { sources: [repository.source], required: ["acme.pending"] });
			const second = await started(t, at);
			const [listed] = (await readyListing(second)).sources;
			assert.deepEqual([listed?.running, listed?.state.kind], [view.running, "failed"]);
			if (fails === "required") {
				const retried = await (await runtimeOf(second)).plugins.sources.submit(
					[{ kind: "follow", source: listed!.source, revision: listed!.revision, staged: undefined }],
					context,
				);
				assert.deepEqual(
					retried.changes.map(({ outcome }) => outcome.kind),
					["refused"],
				);
			}
			await second.stop(context);
			const third = await started(t, at);
			const [last] = (await readyListing(third)).sources;
			assert.deepEqual([last?.running, last?.pending?.kind], [view.running, "install"]);
		});

	// Final review, round 3 (Astra): a Retry linking the pending update kept its failedRequest, so a lost copy of it
	// refused every start.
	it("recovers a pending update that failed to load once and went through on Retry, once its copy is lost", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("retried-pending", sourcePlugin("acme.retried"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		const [view] = (await readyListing(first)).sources;
		// The next commit's server facet fails while the flag is set (a transient failure).
		await repository.commit({
			"server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { if (process.env.PI_ROAM_TEST_TRANSIENT === "1") throw new Error("transient"); });\n',
		});
		const sources = (await runtimeOf(first)).plugins.sources;
		const next = staged(await sources.stage(view!.request, undefined, context));
		// Something else holds the link's name: the flip fails, the update stays pending with its copy.
		const link = join(sourceDirs(at.dataDir).sources, view!.repository);
		await unlink(link);
		await writeFile(link, "occupied");
		assert.equal(
			(await sources.submit([{ kind: "update", staged: next }], context)).changes[0]?.outcome.kind,
			"pending",
		);
		await first.stop(context);
		await unlink(link);
		process.env.PI_ROAM_TEST_TRANSIENT = "1";
		t.after(() => delete process.env.PI_ROAM_TEST_TRANSIENT);
		await assert.rejects(started(t, at));
		delete process.env.PI_ROAM_TEST_TRANSIENT;
		const second = await started(t, at);
		const [listed] = (await readyListing(second)).sources;
		assert.deepEqual([listed?.state.kind, listed?.pending?.kind], ["failed", "install"]);
		const retried = await (await runtimeOf(second)).plugins.sources.submit(
			[{ kind: "follow", source: listed!.source, revision: listed!.revision, staged: undefined }],
			context,
		);
		assert.deepEqual([retried.changes[0]?.outcome.kind, retried.rollout.kind], ["retried", "applied"]);
		await second.stop(context);
		await rm(sourceDirs(at.dataDir).copies, { recursive: true, force: true });
		const third = await started(t, at);
		assert.deepEqual((await readyListing(third)).sources[0]?.running, next.artifact, "recovered exactly");
	});

	// Final review, round 4 (Astra): clearing the copy's mark failed after the link changed, so the flip counted as
	// failed and no Retry rolled the changed link out. (Run as a user a read-only folder binds: not root.)
	it("rolls out a Retry whose copy's mark can't be cleared: the link changed, the new version runs", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("unmarked", sourcePlugin("acme.unmarked"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		const [view] = (await readyListing(first)).sources;
		await repository.commit({
			...sourcePlugin("acme.unmarked", "2.0.0"),
			"server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { if (process.env.PI_ROAM_TEST_TRANSIENT === "1") throw new Error("transient"); });\n',
		});
		const sources = (await runtimeOf(first)).plugins.sources;
		const next = staged(await sources.stage(view!.request, undefined, context));
		const link = join(sourceDirs(at.dataDir).sources, view!.repository);
		await unlink(link);
		await writeFile(link, "occupied");
		assert.equal(
			(await sources.submit([{ kind: "update", staged: next }], context)).changes[0]?.outcome.kind,
			"pending",
		);
		await first.stop(context);
		await unlink(link);
		process.env.PI_ROAM_TEST_TRANSIENT = "1";
		t.after(() => delete process.env.PI_ROAM_TEST_TRANSIENT);
		await assert.rejects(started(t, at));
		delete process.env.PI_ROAM_TEST_TRANSIENT;
		const second = await started(t, at);
		const runtime = await runtimeOf(second);
		const version = () => runtime.plugins.rows().byName("acme.unmarked" as PluginName)?.manifest?.version;
		assert.equal(version(), "1.0.0");
		const [listed] = (await readyListing(second)).sources;
		// The copy's record can't be written: its mark stays.
		const copy = join(sourceDirs(at.dataDir).copies, next.copy!);
		await chmod(copy, 0o500);
		let retried: Awaited<ReturnType<typeof runtime.plugins.sources.submit>>;
		try {
			retried = await runtime.plugins.sources.submit(
				[{ kind: "follow", source: listed!.source, revision: listed!.revision, staged: undefined }],
				context,
			);
		} finally {
			await chmod(copy, 0o700);
		}
		assert.deepEqual([retried.changes[0]?.outcome.kind, retried.rollout.kind], ["retried", "applied"]);
		assert.equal(version(), "2.0.0");
		const [after] = (await readyListing(second)).sources;
		assert.deepEqual([after?.case, after?.running], ["current", next.artifact]);
	});

	// Final review (Astra 3): the startup commit wrote the plan's change of a pending update and skipped the install
	// the start made, so the record said 1 while the link served what was installed.
	for (const after of ["kept", "superseded", "lost"] as const)
		it(`records what the start linked for the device policy's pending update (its target ${after})`, async (t) => {
			const at = await pi(t);
			const { temp, clean } = folders();
			t.after(clean);
			const repository = await gitRepository(`pending-${after}`, sourcePlugin("acme.pending"), temp);
			await policy(at.admin, { sources: [repository.source] });
			const first = await started(t, at);
			const [view] = (await readyListing(first)).sources;
			await repository.commit(sourcePlugin("acme.pending", "2.0.0"));
			const sources = (await runtimeOf(first)).plugins.sources;
			const next = staged(await sources.stage(view!.request, undefined, context));
			// Something else holds the link's name: the flip fails, the update stays pending with its copy.
			const link = join(sourceDirs(at.dataDir).sources, view!.repository);
			await unlink(link);
			await writeFile(link, "occupied");
			const result = await sources.submit([{ kind: "update", staged: next }], context);
			assert.deepEqual(
				result.changes.map(({ outcome }) => outcome.kind),
				["pending"],
			);
			await first.stop(context);
			await unlink(link);
			if (after === "lost") await rm(join(sourceDirs(at.dataDir).copies, next.copy!), { recursive: true });
			if (after === "superseded") {
				await repository.commit(sourcePlugin("acme.pending", "3.0.0"));
				await policy(at.admin, { sources: [`${repository.source}@${repository.head()}`] });
			}
			const second = await started(t, at);
			const [listed] = (await readyListing(second)).sources;
			assert.equal(listed?.case, "current");
			const commit = listed?.running?.kind === "git" ? listed.running.commit : undefined;
			assert.equal(commit, repository.head());
			// The target linked already is not fetched again.
			if (after === "kept")
				assert.equal(await readlink(link), join(sourceDirs(at.dataDir).copies, next.copy!, "package"));
		});

	// Final review (Astra 5, Opus M2): the row said ready, so the page offered no Retry.
	it("marks a provisional copy failed when its plugins fail to load; the next starts serve the earlier copy, its row failed", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("loaded", sourcePlugin("acme.loaded"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		const earlier = repository.head();
		// The next commit's server facet throws as it loads.
		await repository.commit({
			"server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("boom"); });\n',
		});
		await policy(at.admin, { sources: [`${repository.source}@${repository.head()}`] });
		await assert.rejects(first.restart(context));
		const third = await started(t, at);
		const [source] = (await readyListing(third)).sources;
		assert.equal(
			source?.running?.kind === "git" ? source.running.commit : undefined,
			earlier,
			"the earlier copy serves",
		);
		assert.ok((await rowOf(third, "acme.loaded")) !== undefined);
		const failed = (state: ListedState | undefined) => (state?.kind === "failed" ? state.why : undefined);
		assert.match(failed(source?.state) ?? "", /failed to load at the last start; the device policy's earlier copy/);
		await third.stop(context);
		const fourth = await started(t, at);
		const [again] = (await readyListing(fourth)).sources;
		assert.equal(again?.running?.kind === "git" ? again.running.commit : undefined, earlier);
		assert.equal(failed(again?.state), failed(source?.state), "said at every start until a Retry");
	});

	// Final review (Astra 4a): the mark was read only through the link, which a start stopped before its commit had
	// already pointed back at the earlier copy: the next start tried the failed request again.
	it("keeps a failed load's mark through a start another source stopped before its commit", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("marked", sourcePlugin("acme.marked"), temp);
		await policy(at.admin, { sources: [`${repository.source}@${repository.head()}`] });
		const first = await started(t, at);
		const [view] = (await readyListing(first)).sources;
		assert.ok(view?.running, "the initial source runs");
		await first.stop(context);
		await repository.commit({
			"server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("boom"); });\n',
		});
		await policy(at.admin, { sources: [repository.source] });
		await assert.rejects(started(t, at));
		const other = await gitRepository("other", sourcePlugin("acme.other"), temp);
		other.unreachable();
		await policy(at.admin, { sources: [repository.source, other.source] });
		await assert.rejects(started(t, at), SourcesRefused);
		await policy(at.admin, { sources: [repository.source] });
		const fallback = await started(t, at);
		assert.deepEqual((await readyListing(fallback)).sources[0]?.running, view.running, "the earlier copy serves");
	});

	// Opus, ERNDL-1737 final review (M1): a Retry kept the request's failedRequest, so its lost copy was never recovered.
	it("retried, then its copy lost (a restored backup), is recovered exactly at the next start", async (t) => {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const repository = await gitRepository("flaky", sourcePlugin("acme.flaky"), temp);
		await policy(at.admin, { sources: [repository.source] });
		const first = await started(t, at);
		await readyListing(first);
		// The next commit's server facet fails while the flag is set (a transient failure).
		await repository.commit({
			"server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { if (process.env.PI_ROAM_TEST_FLAKY === "1") throw new Error("flaky"); });\n',
		});
		process.env.PI_ROAM_TEST_FLAKY = "1";
		t.after(() => delete process.env.PI_ROAM_TEST_FLAKY);
		await policy(at.admin, { sources: [`${repository.source}@${repository.head()}`] });
		await assert.rejects(first.restart(context));
		const third = await started(t, at);
		const [view] = (await readyListing(third)).sources;
		assert.equal(view?.case, "changed");
		// The failure has passed: Retry (the design's way to try a failed device policy request again).
		delete process.env.PI_ROAM_TEST_FLAKY;
		const sources = (await runtimeOf(third)).plugins.sources;
		const result = await sources.stage(view!.request, undefined, context);
		assert.equal(result.kind, "staged");
		const submitted = await sources.submit(
			[{ kind: "follow", source: view!.source, staged: staged(result), revision: view!.revision }],
			context,
		);
		assert.deepEqual(
			submitted.changes.map(({ outcome }) => outcome.kind),
			["retried"],
		);
		const after = await eventually(
			async () => (await readyListing(third)).sources[0],
			(each) => each?.case === "current",
		);
		assert.equal(after?.case, "current");
		await third.stop(context);
		await rm(sourceDirs(third.dataDir).copies, { recursive: true, force: true });
		const fourth = await started(t, at);
		const row = (await runtimeOf(fourth)).plugins.rows().byName("acme.flaky" as PluginName);
		assert.ok(row !== undefined, "its committed artifact recovered exactly, as for any lost copy");
	});

	it("refuses the start when an admin's source can't be installed and no earlier copy serves", async (t) => {
		const at = await pi(t);
		const one = await folder(t, "pi-roam-acme-one-");
		await plugin(one, "acme.one");
		// A repository that depends on `@earendil-works/pi-roam` itself: the staging refuses it.
		await writeFile(
			join(one, "package.json"),
			JSON.stringify({ name: "acme-one", version: "1.0.0", dependencies: { "@earendil-works/pi-roam": "1.0.0" } }),
		);
		await policy(at.admin, { sources: [one] });
		const error = await started(t, at).then(
			() => assert.fail("the start was refused"),
			(error: unknown) => error,
		);
		assert.ok(error instanceof SourcesRefused, String(error));
		assert.equal(error.problems.length, 1);
		assert.ok(error.problems[0]!.startsWith(`${one}: `), error.problems[0]);
	});

	// E's end-to-end case (ERNDL-1842 design, "an admin source moved"): a missing admin source never vanishes silently.
	it("refuses an apply naming an admin source whose folder went, the set that runs staying; the folder back, accepted", async (t) => {
		const at = await pi(t);
		const parent = await folder(t, "pi-roam-acme-moved-");
		const one = join(parent, "one");
		await plugin(one, "acme.one");
		await policy(at.admin, { sources: [one] });
		const server = await started(t, at);
		assert.ok((await rowOf(server, "acme.one")) !== undefined);
		await rename(one, join(parent, "away"));
		const refused = await server.apply(context).then(
			() => assert.fail("the apply was refused"),
			(error: unknown) => error,
		);
		assert.ok(refused instanceof RequiredRefused, String(refused));
		assert.deepEqual(refused.problems, [
			`${one}, which ${join(at.admin, "pi.json")} loads, supplied no plugin (its link leads nowhere)`,
		]);
		assert.ok((await rowOf(server, "acme.one")) !== undefined, "the set that runs stays");
		await rename(join(parent, "away"), one);
		await server.apply(context);
		assert.ok((await rowOf(server, "acme.one")) !== undefined);
	});
});

/** The plugin sources' list once ready (after the startup commit). */
async function readyListing(server: TestServer): Promise<Extract<SourcesListing, { kind: "ready" }>> {
	const runtime = await runtimeOf(server);
	const listed = await eventually(
		async () => {
			const attached = await runtime.plugins.sources.listed({ advance: () => {}, end: () => {} }, context);
			attached?.detach();
			return attached?.value;
		},
		(value) => value?.kind === "ready",
	);
	assert.ok(listed?.kind === "ready");
	return listed;
}

describe("the owner's sources", () => {
	for (const rule of [{ ownFolder: false }, { allowSources: [] }]) {
		// Astra, final review: the list said a source wasn't admitted while its plugins kept running.
		it(`run while admitted and not once ${JSON.stringify(rule)} denies them, their source kept`, async (t) => {
			const at = await pi(t);
			const repository = await folder(t, "pi-roam-ana-source-");
			await write(repository, sourcePlugin("ana.plugin"));
			const server = await started(t, at);
			const sources = await sourcesOf(server);
			await listing(sources);
			const first = staged(await sources.stage(repository, undefined, context));
			await sources.submit([{ kind: "add", staged: first, turnOn: [] }], context);
			const running = async (on: TestServer) =>
				(await followed((await runtimeOf(on)).plugins.applied, () => true)).kinds.server?.map(({ name }) => name);
			assert.deepEqual(await running(server), ["ana.plugin"]);
			await policy(at.admin, rule);
			const again = await server.restart(context);
			t.after(() => again.close(context));
			const listed = await listing((await runtimeOf(again)).plugins.sources);
			assert.equal(listed.sources[0]?.admitted, false, "listed, not admitted");
			const row = (await runtimeOf(again)).plugins
				.rows()
				.all.find(({ manifest }) => manifest?.name === "ana.plugin");
			assert.match(row?.verdict.kind === "refused" ? row.verdict.reason : "", /device policy/);
			await again.apply(context);
			assert.deepEqual(await running(again), [], "not after a restart, nor after Apply");
		});
	}

	// Design §5: permitted → refused → permitted keeps the owner's switch.
	it("keep the owner's switch while refused, and run as it says once admitted again", async (t) => {
		const at = await pi(t);
		const repositories = await folder(t, "pi-roam-ana-sources-");
		for (const name of ["ana.off", "ana.on"]) await write(join(repositories, name), sourcePlugin(name));
		let server = await started(t, at);
		const sources = await sourcesOf(server);
		await listing(sources);
		for (const name of ["ana.off", "ana.on"]) {
			const added = staged(await sources.stage(join(repositories, name), undefined, context));
			await sources.submit([{ kind: "add", staged: added, turnOn: [] }], context);
		}
		const switched = await (await runtimeOf(server)).plugins.change(
			{ kind: "switch", request: { plugins: ["ana.off" as PluginName], on: false } },
			context,
		);
		assert.notEqual(switched.kind, "refused");
		const state = async () => {
			const runtime = await runtimeOf(server);
			const rows = runtime.plugins.rows().all.filter(({ manifest }) => manifest?.name?.startsWith("ana.") === true);
			const applied = await followed(runtime.plugins.applied, () => true);
			return {
				rows: rows.map(({ manifest, verdict, switch: on }) => ({
					name: manifest?.name,
					verdict: verdict.kind,
					on,
				})),
				running: applied.kinds.server?.map(({ name }) => name),
			};
		};
		const off = { kind: "free", on: false, from: "app" };
		const before = await state();
		assert.deepEqual(before.running, ["ana.on"]);
		assert.deepEqual(before.rows.find(({ name }) => name === "ana.off")?.on, off);
		await policy(at.admin, { allowSources: [] });
		server = await server.restart(context);
		t.after(() => server.close(context));
		const refused = await state();
		assert.deepEqual(refused.running, [], "neither runs while refused");
		assert.deepEqual(
			refused.rows.map(({ verdict }) => verdict),
			["refused", "refused"],
		);
		// Admitted again, by a pattern this time, while the owner's folders aren't loaded.
		await policy(at.admin, { ownFolder: false, allowSources: [{ folder: repositories }] });
		server = await server.restart(context);
		const again = await state();
		assert.deepEqual(again.running, ["ana.on"], "the one switched on runs, the one switched off doesn't");
		assert.deepEqual(again.rows.find(({ name }) => name === "ana.off")?.on, off, "the switch kept");
	});
});

describe("an owner's source the device policy doesn't admit", () => {
	/**
	 * A Pi running the admin's git source `acme.only` (v1, repository `name`: one per case, the addresses being the
	 * process's) beside the owner's folder source `ana.helper`, then
	 * `allowSources: []` with the admin's source at `request` (its head is v2, requiring `ana.helper`), restarted: the
	 * server and v1's running copy.
	 */
	async function requiringRefused(t: TestContext, name: string, request: (source: string, head: string) => string) {
		const at = await pi(t);
		const { temp, clean } = folders();
		t.after(clean);
		const admin = await gitRepository(name, sourcePlugin("acme.only"), temp);
		await policy(at.admin, { sources: [admin.source] });
		const first = await started(t, at);
		const [v1] = (await readyListing(first)).sources;
		assert.ok(v1?.running, "v1 runs before the update");
		const helper = await folder(t, "pi-roam-ana-helper-");
		await write(helper, sourcePlugin("ana.helper"));
		const sources = await sourcesOf(first);
		const added = staged(await sources.stage(helper, undefined, context));
		await sources.submit([{ kind: "add", staged: added, turnOn: [] }], context);
		await admin.commit({
			"plugin.json": JSON.stringify({
				name: "acme.only",
				version: "2.0.0",
				title: "Only",
				description: "Only.",
				requires: ["ana.helper"],
			}),
		});
		await policy(at.admin, { sources: [request(admin.source, admin.head())], allowSources: [] });
		const server = await first.restart(context);
		t.after(() => server.close(context));
		const [only, owner] = (await readyListing(server)).sources;
		assert.equal(owner?.admitted, false, "the owner's source is listed, not admitted");
		assert.deepEqual(only?.running, v1.running, "the start puts back v1");
		return { server, running: v1.running };
	}

	// Astra, final recheck: the start's check counted the refused owner's plugin as there, and the start then failed.
	it("satisfies no requirement in the start's check: a pinned update needing it is put back", async (t) => {
		const { server } = await requiringRefused(t, "only-pinned", (source, head) => `${source}@${head}`);
		assert.ok((await rowOf(server, "acme.only")) !== undefined, "v1 loads");
	});

	// Astra, final recheck: a publication's check counted it too; the next start then failed.
	it("satisfies no requirement in a publication's check: an update needing it is refused", async (t) => {
		const { server, running } = await requiringRefused(t, "only-tracking", (source) => source);
		const sources = await sourcesOf(server);
		const [only] = (await listing(sources)).sources;
		const next = staged(await sources.stage(only!.request, undefined, context));
		const { changes } = await sources.submit([{ kind: "update", staged: next }], context);
		assert.equal(changes[0]?.outcome.kind, "refused", "the publication's check refuses the update before its commit");
		const again = await server.restart(context);
		t.after(() => again.close(context));
		assert.deepEqual((await readyListing(again)).sources[0]?.running, running, "v1 still serves at the next start");
	});
});

describe("attribution by listing", () => {
	/** The problems of `server`'s last discovery, each as `<error> (<root>)`. */
	async function problemsOf(server: TestServer): Promise<readonly string[]> {
		const followed = await (await runtimeOf(server)).plugins.discovery({ advance: () => {}, end: () => {} }, context);
		followed?.detach();
		return (followed?.value.problems ?? []).map(({ path, error }) => `${path}: ${error}`);
	}

	/** Writes a `package.json` that doesn't read into `dir`, a repository's top. */
	const broken = (dir: string) => writeFile(join(dir, "package.json"), "{ not json");

	// Design §5: a broken admin link beside a broken owner one; a bad package.json at the link's own target.
	it("refuses the start for a broken device policy's source, only reporting a broken owner's one", async (t) => {
		const at = await pi(t);
		const one = await folder(t, "pi-roam-acme-one-");
		await plugin(one, "acme.one");
		const mine = await folder(t, "pi-roam-ana-mine-");
		await write(mine, sourcePlugin("ana.mine"));
		await policy(at.admin, { sources: [one] });
		const first = await started(t, at);
		const sources = await sourcesOf(first);
		await listing(sources);
		const added = await sources.submit(
			[{ kind: "add", staged: staged(await sources.stage(mine, undefined, context)), turnOn: [] }],
			context,
		);
		assert.equal(added.changes[0]?.outcome.kind, "installed", JSON.stringify(added));
		await broken(mine);
		const second = await first.restart(context);
		t.after(() => second.close(context));
		assert.ok((await rowOf(second, "acme.one")) !== undefined, "the device policy's plugin loads");
		assert.deepEqual(
			await problemsOf(second),
			[`${mine}: package.json: Expected property name or '}' in JSON at position 2 (line 1 column 3)`],
			"the owner's broken source is a problem shown",
		);
		await broken(one);
		const error = await second.restart(context).then(
			() => assert.fail("the start was refused"),
			(error: unknown) => error,
		);
		assert.ok(error instanceof RequiredRefused, String(error));
		assert.deepEqual(error.problems.length, 1, String(error));
		assert.match(error.problems[0]!, new RegExp(`^${one}`), "named by the device policy's source");
	});

	// Design §5: a repository's missing entry is reported at its lexical path, which no real path of a root holds.
	it("refuses the start for a missing entry of the device policy's repository, by its source", async (t) => {
		const at = await pi(t);
		const suite = await folder(t, "pi-roam-acme-suite-");
		const list = (plugins: readonly string[]) =>
			writeFile(join(suite, "package.json"), JSON.stringify({ name: "suite", chord: { plugins } }));
		await list(["tools"]);
		await plugin(join(suite, "tools"), "acme.tools");
		await policy(at.admin, { sources: [suite] });
		const first = await started(t, at);
		await list(["tools", "gone"]);
		const error = await first.restart(context).then(
			() => assert.fail("the start was refused"),
			(error: unknown) => error,
		);
		assert.ok(error instanceof RequiredRefused, String(error));
		assert.match(error.problems[0]!, new RegExp(`^${suite}.*gone`), "named by the device policy's source");
	});

	// Design §5: a merge-made duplicate is the listing's that made it: the later root's.
	it("takes an owner's folder named like the device policy's link as the owner's problem, the source loading", async (t) => {
		const at = await pi(t);
		const one = await folder(t, "pi-roam-acme-one-");
		await plugin(one, "acme.one");
		await policy(at.admin, { sources: [one] });
		const first = await started(t, at);
		const [listed] = (await readyListing(first)).sources;
		await plugin(join(at.dataDir, "plugins", listed!.repository), "ana.copy");
		const second = await first.restart(context);
		t.after(() => second.close(context));
		assert.ok((await rowOf(second, "acme.one")) !== undefined, "the device policy's plugin loads");
		const copy = join(at.dataDir, "plugins", listed!.repository);
		assert.deepEqual(await problemsOf(second), [`${copy}: plugin "${listed!.repository}" is in ${one} already`]);
	});

	// Design §5: an owner's folder source that is an alias of the device policy's folder.
	it("refuses an owner's folder source that is an alias of the device policy's folder of repositories", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "pi-roam-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools");
		const alias = join(await folder(t, "pi-roam-ana-alias-"), "tools");
		await symlink(join(acme, "tools"), alias);
		await policy(at.admin, { sources: [acme] });
		const server = await started(t, at);
		const sources = await sourcesOf(server);
		await listing(sources);
		const result = await sources.stage(alias, undefined, context);
		assert.equal(result.kind, "refused");
		assert.equal((await rowOf(server, "acme.tools"))?.switch?.kind, "required", "the device policy's stays its own");
	});

	// Astra, carry-over review: the refusal at staging never reached discovery. An owner's alias installed before the
	// device policy's folder appears: Chord's merge reports it in the sources root, at the device policy's plugin's path.
	it("takes an owner's alias installed before the device policy's folder as the owner's problem, by its listing", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "pi-roam-acme-plugins-");
		await plugin(join(acme, "tools"), "acme.tools");
		const alias = join(await folder(t, "pi-roam-ana-alias-"), "tools");
		await symlink(join(acme, "tools"), alias);
		const first = await started(t, at);
		const sources = await sourcesOf(first);
		await listing(sources);
		const added = await sources.submit(
			[{ kind: "add", staged: staged(await sources.stage(alias, undefined, context)), turnOn: [] }],
			context,
		);
		assert.equal(added.changes[0]?.outcome.kind, "installed");
		await policy(at.admin, { sources: [acme] });
		const second = await first.restart(context);
		t.after(() => second.close(context));
		const { problems } = await followed((await runtimeOf(second)).plugins.discovery, () => true);
		assert.deepEqual(
			problems.map(({ root, error }) => ({ root, overlaps: /overlaps plugin/.test(error) })),
			[{ root: sourceDirs(at.dataDir).sources, overlaps: true }],
			"the owner's link's problem, in the sources root",
		);
		assert.equal((await rowOf(second, "acme.tools"))?.switch?.kind, "required", "the device policy's stays its own");
	});
});

describe("a bad folder in an admin's folder of repositories", () => {
	// Astra, final review: the start failed as "see the log", with neither the reason nor the device policy's file.
	it("refuses the start naming the source and the device policy's file", async (t) => {
		const at = await pi(t);
		const acme = await folder(t, "pi-roam-acme-plugins-");
		await mkdir(join(acme, "mine"));
		await writeFile(join(acme, "mine", "server.ts"), "export default {};\n");
		await policy(at.admin, { sources: [acme] });
		const [problem] = await refusedStart(t, at);
		assert.match(problem!, new RegExp(`from ${acme} \\(${join(at.admin, "pi.json")}\\): no plugin\\.json`));
	});
});

describe("a restart", () => {
	// Astra, final review: a restart went on when the device policy went bad while the checkout's check ran.
	it("is refused when the device policy goes bad while the checkout is checked (its start check answers policy)", async (t) => {
		const at = await pi(t);
		const server = await started(t, at);
		const runtime = await runtimeOf(server);
		const checking = runtime.startCheck(context);
		await policy(at.admin, { deny: ["pi.chrome"] });
		await runtime.config.reconcile(context);
		const check = await checking;
		assert.equal(check.kind, "policy", JSON.stringify(check));
	});
});

describe("the start's refusals", () => {
	it("refuses the Pi's own keys in the device policy with a hint, as its published schema does", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { off: ["pi.ssh"] });
		await assert.rejects(started(t, at), (error: unknown) => {
			assert.ok(error instanceof ConfigRefused, String(error));
			assert.match(error.message, /\/plugins\/off: unknown key: use deny \(never loads\)/);
			return true;
		});
	});

	it("refuses a section whose meaning can't apply, each problem with its place", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { required: ["acme.tools"], deny: ["acme.tools"] });
		await assert.rejects(started(t, at), (error: unknown) => {
			assert.ok(error instanceof PolicyRefused, String(error));
			assert.deepEqual(
				error.problems.map(({ at: pointer, text }) => `${pointer}: ${text}`),
				["/plugins/deny/0: acme.tools is both required and denied"],
			);
			return true;
		});
	});

	// Design §5: repeated failed starts in one process close every config reader they opened.
	it("closes the config reader of every failed start, whatever refused it", async (t) => {
		const at = await pi(t);
		const booted = t.mock.method(ConfigReader.prototype, "boot");
		const closed = t.mock.method(ConfigReader.prototype, "close");
		const refusals = [
			{ section: { off: ["pi.ssh"] }, refusal: ConfigRefused },
			{ section: { required: ["acme.tools"], deny: ["acme.tools"] }, refusal: PolicyRefused },
			{ section: { required: ["acme.tools"] }, refusal: RequiredRefused },
		];
		for (const { section, refusal } of [...refusals, ...refusals]) {
			await policy(at.admin, section);
			await assert.rejects(started(t, at), refusal);
		}
		const opened = new Set(booted.mock.calls.map((call) => call.this));
		assert.equal(opened.size, 6, "one reader a start");
		const left = [...opened].filter((reader) => !closed.mock.calls.some((call) => call.this === reader));
		assert.equal(left.length, 0, "every failed start's reader closed");
	});

	it("refuses a test's own folder that is no plugin: its root is required", async (t) => {
		const dir = join(await folder(t, "pi-roam-tested-"), "broken");
		await mkdir(dir);
		await writeFile(join(dir, "server.ts"), "export default {};\n");
		const start = testServer({ plugins: [dir], leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		await assert.rejects(
			start.then(async (server) => {
				await server.close(context);
				return server;
			}),
			/is refused: no plugin\.json/,
		);
	});
});

describe("the last device policy file removed", () => {
	it("reports ownFolder: false as running until a restart, and nothing after it", async (t) => {
		const at = await pi(t);
		await policy(at.admin, { ownFolder: false });
		const server = await started(t, at);
		await rm(join(at.admin, "pi.json"));
		const entries = async (on: TestServer) => {
			const answer = await (await runtimeOf(on)).config.check(context);
			return answer.files
				.find(({ name }) => name === "pi.json")
				?.entries.filter(({ reporter }) => reporter === "pi.plugin-policy")
				.map(({ at: pointer, status, running, effective }) => [pointer, status, running, effective]);
		};
		assert.deepEqual(await entries(server), [["/plugins/ownFolder", "next-start", false, true]]);
		const again = await server.restart(context);
		t.after(() => again.close(context));
		assert.deepEqual(await entries(again), []);
	});
});
