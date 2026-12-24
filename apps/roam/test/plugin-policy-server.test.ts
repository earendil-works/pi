// The device policy over plugins on a running server (`src/server.ts`, `ServerRuntime.plugins.policy`): the policy the
// start compiled holds; the owner's roots load without a device policy, and nothing waits for a restart; an edit of the
// device policy the next start would refuse shows as `invalid`, with its file, until it is fixed. The owner's roots are
// discovered as the Pi names them: a link changed to another folder is followed at the next apply. A named Pi's two
// owner roots (as `piDirsOn` lays them out; a launched Pi Roam server reads the machine's own device policy, so the
// command's fixture can't give it one) are both left out under `ownFolder: false`, neither listed nor made; under a
// config folder the user can't write, a missing own root counts as empty and the family's loads.

import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import fs, { chmod, mkdir, mkdtemp, realpath, rename, rm, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { CodeCache, FacetCache } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT as context, type PluginsPolicy, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { type PluginSources, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../src/config/places.ts";
import { inOneDirectory, piDirsOn } from "../src/files.ts";
import { PLUGINS, WORKER } from "../src/install.ts";
import { NO_PLUGIN_POLICY, type PluginPolicy } from "../src/plugin-policy.ts";
import { PluginSelection } from "../src/plugin-selection.ts";
import { BASE_REQUIRED } from "../src/required-plugins.ts";
import { startServer } from "../src/server.ts";
import { compiledCodeApart } from "./case-end.ts";
import { recording } from "./observer.ts";
import { folders, followed, listing, plugin as sourcePlugin, staged, write } from "./plugin-sources/sources-server.ts";
import { onlyBuiltIns, pageHtml } from "./support.ts";
import { eventually } from "./until.ts";

/**
 * The compiled code of the servers over a case's own directory, in the run's temporary folder: a server writes it in the
 * background, also after its close, so it can't lie in a directory the case removes.
 */
const CODE = new CodeCache(join(tmpdir(), "pi-roam-policy-code"));

/** A facet that does nothing. */
const FACET = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

describe("the device policy over plugins on a running server", () => {
	it("loads the owner's roots without a device policy, and says what the device policy's edits would change", async (t) => {
		const admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
		t.after(() => rm(admin, { recursive: true, force: true }));
		const server = await testServer(
			{ admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
			context,
		);
		t.after(() => server.close(context));
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		// The base's value followed as an object follows it; no watchable shows it here, so the waits poll what came.
		const policy = recording<PluginsPolicy>();
		const attached = await runtime.plugins.policy(policy, context);
		t.after(() => attached?.detach());
		assert.deepEqual(attached?.value, { ownFolder: { on: true, origin: null }, change: { kind: "same" } });
		// A deny added: it applies at the next start, the file that set it named.
		await writeFile(join(admin, "pi.json"), '{ "plugins": { "deny": ["pi.ssh"] } }');
		const changed = await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "changed",
		);
		assert.deepEqual(changed, { kind: "changed", fields: ["deny"], origins: [join(admin, "pi.json")] });
		// A name both required and denied: the next start would refuse it.
		await writeFile(join(admin, "pi.json"), '{ "plugins": { "deny": ["pi.ssh"], "required": ["pi.ssh"] } }');
		const invalid = await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "invalid",
		);
		assert.equal(invalid?.kind === "invalid" && invalid.problems.every((text) => text.includes(admin)), true);
		// Astra, W1 review: a problem's place reached the page past the file's display. It is cut back as `pi-roam
		// config` shows it: an unknown key's name is no part of it.
		await writeFile(join(admin, "pi.json"), '{ "not-for-display": 1 }');
		const shown = `${join(admin, "pi.json")} /: unknown key`;
		await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "invalid" && change.problems.includes(shown),
		);
		assert.doesNotMatch(JSON.stringify(policy.values.at(-1)), /not-for-display/);
		const file = (await runtime.config.reports(context)).find(({ name }) => name === "pi.json");
		assert.equal(file?.problems[0]?.at, "/", "where `pi-roam config` says it too");
		// Opus, W1 review: a restart into a start that would refuse is refused, with the same problems.
		await assert.rejects(
			runtime.startCheck(withAbortSignal(AbortSignal.abort(new Error("the caller left")), context)),
			/the caller left/,
			"an ended caller gets no policy answer",
		);
		const check = await runtime.startCheck(context);
		assert.equal(check.kind === "policy" && check.problems.includes(shown), true, JSON.stringify(check));
		await writeFile(join(admin, "pi.json"), "{}");
		await eventually(
			() => policy.values.at(-1)?.change,
			(change) => change?.kind === "same",
		);
	});
});

/** A preview of a folder source of one plugin (`acme.extra`) made in `dir`: staged and discarded, throwing if it fails. */
async function previewing(sources: PluginSources, dir: string): Promise<() => Promise<void>> {
	await write(dir, sourcePlugin("acme.extra"));
	return async () => sources.discard(staged(await sources.stage(dir, undefined, context)), context);
}

describe("the owner's plugin roots on a running server", () => {
	/**
	 * A server over `own` (one directory, or `dirs` laid out in it) with no built-in plugins and `policy`, closed after
	 * the case, `own` removed then: a running one still writes there, and a case's `after` steps run in their order.
	 */
	async function started(t: TestContext, own: string, policy: PluginPolicy, dirs = inOneDirectory(own)) {
		const config = await openConfig(await configPlaces(dirs.config, NO_ADMIN), context);
		const server = await startServer(
			{
				dirs,
				config,
				home: own,
				policy,
				shipped: [{ path: PLUGINS, only: [] }],
				// None of the built-ins: none of them is required.
				omitted: new Set(BASE_REQUIRED.keys()),
				bases: { kind: "installed" },
				port: 0,
				version: "test",
				worker: WORKER,
				onStop: () => {},
				supervised: false,
				failedStarts: [],
				modelCatalogOrigin: null,
				codeCache: CODE,
				onError: () => {},
			},
			context,
		);
		t.after(async () => {
			try {
				await server.close(context);
			} finally {
				await rm(own, { recursive: true, force: true });
			}
		});
		return server;
	}

	// Astra, W1 review: a plugin root the device policy leaves out was still checked, and refused the start.
	it("neither checks nor makes an owner's root the device policy leaves out", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-no-roots-")));
		const root = join(own, "plugins");
		await mkdir(root);
		await chmod(root, 0o777);
		const origin = { kind: "file", path: "/etc/pi/pi.json" } as const;
		const server = await started(t, own, { ...NO_PLUGIN_POLICY, ownFolder: { on: false, origin } });
		assert.deepEqual(server.runtime.plugins.rows().all, []);
	});

	// Astra, carry-over review: the Pi's root moved between Chord's listing and the judgement, its copy was judged under
	// no root (no layer, no stack): both copies of one name were refused, and the apply took the only one running off.
	it("refuses an apply whose listing a moved root no longer matches, what runs staying", async (t) => {
		const { temp, clean } = folders();
		const [dataDir, sharedRoot, old, empty] = [await temp(), await temp(), await temp(), await temp()];
		await compiledCodeApart(dataDir);
		const mine = join(dataDir, "plugins");
		const replacement = join(dataDir, "new-link");
		await write(join(old, "local"), sourcePlugin("acme.notes"));
		await write(join(sharedRoot, "fallback"), sourcePlugin("acme.notes"));
		await symlink(old, mine);
		await symlink(empty, replacement);
		const server = await testServer({ dataDir, sharedRoot, leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		t.after(() => server.close(context));
		t.after(clean);
		const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
		const running = async () =>
			(await followed(plugins.applied, () => true)).kinds.server?.map(({ plugin, name }) => `${plugin} ${name}`);
		assert.deepEqual(await running(), ["local acme.notes"]);
		const preview = await previewing(plugins.sources, await temp());
		await preview();
		// The Pi's root moves once Chord listed the roots: when the root set next resolves it.
		const real = fs.realpath;
		let moved = false;
		const hook = t.mock.method(fs, "realpath", (path: string) => {
			if (!moved && path === mine && new Error().stack?.includes("root-set.ts")) {
				renameSync(replacement, mine);
				moved = true;
			}
			return real(path);
		});
		syncBuiltinESMExports();
		try {
			await assert.rejects(server.apply(context), /moved while its plugins were listed/);
		} finally {
			hook.mock.restore();
			syncBuiltinESMExports();
		}
		assert.equal(moved, true);
		assert.deepEqual(await running(), ["local acme.notes"], "what ran still runs");
		// Astra, carry-over recheck: the refused discovery's roots replaced the installed one's, and a preview's check
		// over what runs threw until the next Apply.
		await assert.doesNotReject(preview(), "a preview after the refused discovery");
		// Listed again as it is now: the family's copy is the one there is.
		await server.apply(context);
		assert.deepEqual(await running(), ["fallback acme.notes"]);
		await preview();
	});

	// Astra, carry-over recheck: with no timing hook, a discovery refused for another reason (an admin's source gone)
	// after an owner's root moved left the refused roots in force: a preview threw, the disk back as it was.
	it("keeps the installed discovery's roots through a refused one, for a preview of another source", async (t) => {
		const { temp, clean } = folders();
		const [dataDir, old, next, admin, dir] = [await temp(), await temp(), await temp(), await temp(), await temp()];
		await compiledCodeApart(dataDir);
		const mine = join(dataDir, "plugins");
		const one = join(dir, "one");
		await write(join(old, "notes"), sourcePlugin("acme.notes"));
		await write(one, sourcePlugin("acme.one"));
		await symlink(old, mine);
		await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { sources: [one] } }));
		const server = await testServer(
			{ dataDir, admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
			context,
		);
		t.after(() => server.close(context));
		t.after(clean);
		const { sources } = (await server.host.registry(ServerRuntime, context)).value.plugins;
		await listing(sources);
		const preview = await previewing(sources, await temp());
		await preview();
		await rename(mine, join(dataDir, "previous"));
		await symlink(next, mine);
		await rename(one, join(dir, "away"));
		await assert.rejects(server.apply(context), /supplied no plugin/);
		// The disk as it was: neither the installed discovery nor its plugins changed.
		await rename(join(dir, "away"), one);
		await rm(mine);
		await rename(join(dataDir, "previous"), mine);
		await assert.doesNotReject(preview(), "a preview after the refused discovery");
	});

	// Astra, carry-over recheck 3: the root set never knew the installed discovery (Chord installs a copy of the one
	// judged), so after a root change that applied, a refused Apply left the start's roots under the refused ones.
	for (const refusals of [1, 2]) {
		it(`keeps an applied root change's roots through ${refusals} refused Apply, for a preview of another source`, async (t) => {
			const { temp, clean } = folders();
			const [dataDir, boot, current, admin, dir] = [
				await temp(),
				await temp(),
				await temp(),
				await temp(),
				await temp(),
			];
			await compiledCodeApart(dataDir);
			const mine = join(dataDir, "plugins");
			const one = join(dir, "one");
			await write(join(boot, "a"), sourcePlugin("acme.boot"));
			await write(join(current, "b"), sourcePlugin("acme.current"));
			await write(one, sourcePlugin("acme.one"));
			const pointAt = async (target: string) => {
				const link = join(dataDir, "new-link");
				await symlink(target, link);
				await rename(link, mine);
			};
			await symlink(boot, mine);
			await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { sources: [one] } }));
			const server = await testServer(
				{ dataDir, admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
				context,
			);
			t.after(() => server.close(context));
			t.after(clean);
			const { plugins } = (await server.host.registry(ServerRuntime, context)).value;
			await listing(plugins.sources);
			const preview = await previewing(plugins.sources, await temp());
			const names = async () =>
				(await followed(plugins.applied, () => true)).kinds.server?.map(({ name }) => name).sort();
			await pointAt(current);
			await server.apply(context);
			assert.deepEqual(await names(), ["acme.current", "acme.one"]);
			await preview();
			await rename(one, join(dir, "away"));
			for (let at = 0; at < refusals; at++) {
				await pointAt(await temp());
				await assert.rejects(server.apply(context), /supplied no plugin/);
			}
			await rename(join(dir, "away"), one);
			await pointAt(current);
			assert.deepEqual(await names(), ["acme.current", "acme.one"], "the applied change still runs");
			await assert.doesNotReject(preview(), "a preview after the refused discovery");
		});
	}

	// Astra, carry-over recheck 4: while an Apply built its installed discovery, a worker's first set discovered again
	// (refused); its judgement took the one slot the installed discovery's waited in, so that one was never adopted and
	// a preview failed after the Apply succeeded. With the page served first (the worker's discovery refused for a
	// required plugin's missing requirement), and without (for the device policy's source gone).
	for (const served of [true, false]) {
		it(`adopts an Apply's discovery though a worker's first set discovered again while it built (${served ? "page served" : "no page"})`, async (t) => {
			const { temp, clean } = folders();
			const [dataDir, boot, current, admin, dir] = [
				await temp(),
				await temp(),
				await temp(),
				await temp(),
				await temp(),
			];
			await compiledCodeApart(dataDir);
			const mine = join(dataDir, "plugins");
			const one = join(dir, "one");
			await write(join(boot, "a"), sourcePlugin("acme.boot"));
			await write(join(current, "b"), sourcePlugin("acme.current"));
			await write(one, sourcePlugin("acme.one"));
			if (served) {
				for (const root of [boot, current]) await write(join(root, "common"), sourcePlugin("acme.notes"));
				const manifest = {
					name: "acme.one",
					title: "One",
					description: "One",
					version: "1.0.0",
					requires: ["acme.notes"],
				};
				await writeFile(join(one, "plugin.json"), JSON.stringify(manifest));
			}
			const pointAt = async (target: string) => {
				const link = join(dataDir, "new-link");
				await symlink(target, link);
				await rename(link, mine);
			};
			await symlink(boot, mine);
			await writeFile(join(admin, "pi.json"), JSON.stringify({ plugins: { sources: [one] } }));
			const server = await testServer(
				{ dataDir, admin: { folder: admin }, leaveOut: onlyBuiltIns(), bases: "installed" },
				context,
			);
			t.after(() => server.close(context));
			t.after(clean);
			const runtime = (await server.host.registry(ServerRuntime, context)).value;
			const { plugins } = runtime;
			await listing(plugins.sources);
			if (served) await pageHtml(server.port);
			const preview = await previewing(plugins.sources, await temp());
			const names = async () =>
				(await followed(plugins.applied, () => true)).kinds.server?.map(({ name }) => name).sort();
			const common = served ? ["acme.notes"] : [];
			assert.deepEqual(await names(), ["acme.boot", ...common, "acme.one"].sort());
			await preview();
			await pointAt(current);
			// The Apply's server facet build held, through the run's facet cache (the runner gives every test process one):
			// Chord installed its discovery, which nothing adopted yet.
			const building = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const facet = FacetCache.prototype.facet;
			t.mock.method(
				FacetCache.prototype,
				"facet",
				async function (this: FacetCache, ...args: Parameters<typeof facet>) {
					if (args[0].root === current && args[1] === "server") {
						building.resolve();
						await release.promise;
					}
					return facet.apply(this, args);
				},
			);
			const applying = server.apply(context);
			await Promise.race([building.promise, applying.then(() => assert.fail("the build was held"))]);
			try {
				// A worker's first set discovers again, over a root its discovery is refused for.
				await pointAt(await temp());
				if (!served) await rename(one, join(dir, "away"));
				await runtime.workerScripts(context);
				if (!served) await rename(join(dir, "away"), one);
				await pointAt(current);
				await assert.doesNotReject(preview(), "a preview while the Apply builds");
			} finally {
				release.resolve();
				await applying;
			}
			assert.deepEqual(await names(), ["acme.current", ...common, "acme.one"].sort());
			await assert.doesNotReject(preview(), "a preview after the Apply that a refused discovery crossed");
		});
	}

	/**
	 * A server over the Pi's own root, a link to a folder with plugin `a` (`b` and `c` in two others; each with a server
	 * and a worker facet), its page served. `pointAt` moves the link; `held` holds the first server facet build of a
	 * folder, through the run's facet cache (the runner gives every test process one); `judging` holds the judgement of a
	 * discovery listing a folder, once judged.
	 */
	async function threeRoots(t: TestContext) {
		const { temp, clean } = folders();
		// Close before removing its roots: a live server can still write under dataDir/server during cleanup.
		let running: Awaited<ReturnType<typeof testServer>> | undefined;
		t.after(async () => {
			try {
				await running?.close(context);
			} finally {
				await clean();
			}
		});
		const [dataDir, a, b, c] = [await temp(), await temp(), await temp(), await temp()];
		await compiledCodeApart(dataDir);
		const mine = join(dataDir, "plugins");
		for (const [name, dir] of Object.entries({ a, b, c }))
			await write(join(dir, name), { ...sourcePlugin(`acme.${name}`), "worker.ts": FACET });
		const pointAt = async (target: string) => {
			const link = join(dataDir, "new-link");
			await symlink(target, link);
			await rename(link, mine);
		};
		await pointAt(a);
		const server = await testServer({ dataDir, leaveOut: onlyBuiltIns(), bases: "installed" }, context);
		running = server;
		const runtime = (await server.host.registry(ServerRuntime, context)).value;
		await listing(runtime.plugins.sources);
		await pageHtml(server.port);
		const held = (root: string) => {
			const reached = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const facet = FacetCache.prototype.facet;
			t.mock.method(
				FacetCache.prototype,
				"facet",
				async function (this: FacetCache, ...args: Parameters<typeof facet>) {
					if (args[0].root === root && args[1] === "server") {
						reached.resolve();
						await release.promise;
					}
					return facet.apply(this, args);
				},
			);
			return { reached: reached.promise, release: () => release.resolve() };
		};
		const judging = (root: string) => {
			const reached = Promise.withResolvers<void>();
			const release = Promise.withResolvers<void>();
			const judge = PluginSelection.prototype.judge;
			t.mock.method(
				PluginSelection.prototype,
				"judge",
				async function (this: PluginSelection, ...args: Parameters<typeof judge>) {
					const judged = await judge.apply(this, args);
					if (args[0].plugins.some((plugin) => plugin.root === root)) {
						reached.resolve();
						await release.promise;
					}
					return judged;
				},
			);
			return { reached: reached.promise, release: () => release.resolve() };
		};
		return { server, runtime, pointAt, held, judging, roots: { b, c } };
	}

	// Astra, carry-over recheck 5: a worker's first set adopting its discovery while an Apply judged a later one dropped
	// that one's roots, and the Apply failed ("no plugin root of this start").
	it("applies a discovery judged while a worker's first set adopted an earlier one", async (t) => {
		const { server, runtime, pointAt, held, judging, roots } = await threeRoots(t);
		await pointAt(roots.b);
		const build = held(roots.b);
		const first = runtime.workerScripts(context);
		await Promise.race([build.reached, first.then(() => assert.fail("the build was held"))]);
		try {
			await pointAt(roots.c);
			const judged = judging(roots.c);
			const applying = server.apply(context);
			try {
				await Promise.race([judged.reached, applying.then(() => assert.fail("the judgement was held"))]);
				build.release();
				assert.deepEqual(
					(await first).map(({ plugin }) => plugin.name),
					["b"],
				);
			} finally {
				judged.release();
				await applying;
			}
			assert.deepEqual(
				runtime.plugins.rows().all.map(({ plugin }) => plugin),
				["c"],
				"the Apply's discovery runs",
			);
		} finally {
			build.release();
			await first;
		}
	});

	// Astra, carry-over recheck 5: an Apply's discovery adopted (a read of the rows) while a worker's first set judged a
	// later one dropped that one's roots: its discovery failed and the worker took the earlier set.
	for (const read of [false, true]) {
		it(`gives a worker's first set the files as they are while an Apply builds (rows read: ${read})`, async (t) => {
			const { server, runtime, pointAt, held, judging, roots } = await threeRoots(t);
			await pointAt(roots.b);
			const build = held(roots.b);
			const applying = server.apply(context);
			await Promise.race([build.reached, applying.then(() => assert.fail("the build was held"))]);
			try {
				await pointAt(roots.c);
				const judged = judging(roots.c);
				const first = runtime.workerScripts(context);
				await Promise.race([judged.reached, first.then(() => assert.fail("the judgement was held"))]);
				if (read)
					assert.deepEqual(
						runtime.plugins.rows().all.map(({ plugin }) => plugin),
						["b"],
					);
				judged.release();
				assert.deepEqual(
					(await first).map(({ plugin }) => plugin.name),
					["c"],
					"the worker's set is the files now",
				);
			} finally {
				build.release();
				await applying;
			}
		});
	}

	/** A named Pi's directories in `own` as a release lays them out (`piDirsOn`): its own plugin root, then the family's. */
	const named = (own: string) => piDirsOn(process.platform, {}, own, "test");

	/** A plugin folder `dir` named `name` whose server facet does nothing. */
	async function plugin(dir: string, name: string): Promise<void> {
		await mkdir(dir, { recursive: true });
		await writeFile(join(dir, "server.ts"), FACET);
		await writeFile(
			join(dir, "plugin.json"),
			JSON.stringify({ name, version: "1.0.0", title: name, description: name }),
		);
	}

	// Design §5: the named Pi's two owner roots, both left out by the device policy: neither listed nor made.
	it("leaves both of a named Pi's owner roots out under ownFolder: false", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-named-")));
		const dirs = named(own);
		const [mine, family] = dirs.plugins;
		await plugin(join(family!, "shared"), "acme.shared");
		// The Pi's own root's folder is the user's and writable: a root the policy loaded would be made there.
		await mkdir(dirs.config, { recursive: true, mode: 0o700 });
		const origin = { kind: "file", path: "/etc/pi/pi.json" } as const;
		const server = await started(t, own, { ...NO_PLUGIN_POLICY, ownFolder: { on: false, origin } }, dirs);
		assert.deepEqual(server.runtime.plugins.rows().all, [], "nothing of the family's root");
		await assert.rejects(stat(mine!), { code: "ENOENT" }, "the Pi's own root not made");
	});

	// Design §5: a config folder the user can't write (one Nix made): its missing plugin root counts as empty.
	it("takes a missing own root under a read-only config as empty, the family's loading", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-named-")));
		t.after(() => chmod(named(own).config, 0o700).catch(() => {}));
		const dirs = named(own);
		const [mine, family] = dirs.plugins;
		await plugin(join(family!, "shared"), "acme.shared");
		await mkdir(dirs.config, { recursive: true });
		await chmod(dirs.config, 0o500);
		const server = await started(t, own, NO_PLUGIN_POLICY, dirs);
		assert.deepEqual(
			server.runtime.plugins.rows().all.map(({ manifest }) => manifest?.name),
			["acme.shared"],
		);
		assert.equal(await stat(mine!).catch(() => undefined), undefined, "not made");
	});

	// Astra, W1 review: discovery was given the root's target at the start, while Apply checked the root by its name: a
	// root whose link was changed kept loading the old target.
	it("discovers an owner's root at its link's target now, at each apply", async (t) => {
		const own = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-owner-link-")));
		for (const name of ["old", "new"]) {
			const dir = join(own, name, name);
			await mkdir(dir, { recursive: true });
			await writeFile(
				join(dir, "server.ts"),
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
			);
			await writeFile(
				join(dir, "plugin.json"),
				JSON.stringify({ name: `acme.${name}`, version: "1.0.0", title: name, description: name }),
			);
		}
		const root = join(own, "plugins");
		await symlink(join(own, "old"), root);
		const server = await started(t, own, NO_PLUGIN_POLICY);
		const listed = () => server.runtime.plugins.rows().all.map(({ plugin, origin }) => [plugin, origin]);
		assert.deepEqual(listed(), [["old", "yours"]]);
		await unlink(root);
		await symlink(join(own, "new"), root);
		await server.runtime.apply(context);
		assert.deepEqual(listed(), [["new", "yours"]], "the link's target now, an owner's folder");
	});
});
