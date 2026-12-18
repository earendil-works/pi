// Tests of a surface's build (`surface-build.ts`; owner decision "A" on startup cost): one build shared by every
// waiter, the scripts object following the build's state (building, then each set: nothing pushed; ERNDL-1294, Q-11),
// a rollout step's wait bounded by its context while the build goes on, a failed build answering 503 and failing its
// step, and the close killing the build's child (ERNDL-1243 round 2, must 3). With a build memo (ERNDL-1586): a second
// surface takes the first's base bundle; one under other conditions of its process (`NODE_OPTIONS`) builds its own; a
// surface closed while it waits for another's base build fails, also when that build settles in the same turn.

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { hostKind } from "../../../src/contracts/index.ts";
import { createHost } from "../../../src/host/index.ts";
import { type ScriptsState, WebScripts } from "../../../src/index.ts";
import { createPlugins, type Plugins } from "../../../src/node/plugins/index.ts";
import { BuildMemo } from "../../../src/node/surfaces/build-memo.ts";
import { buildBase } from "../../../src/node/surfaces/bundle.ts";
import { scriptsFacet } from "../../../src/node/surfaces/current.ts";
import { WEB_PREFIX, webSurface } from "../../../src/node/surfaces/index.ts";
import { SurfaceBuild } from "../../../src/node/surfaces/surface-build.ts";
import { waitFor } from "../../wait-for.ts";
import { tempDir } from "../app/support.ts";
import { feedPipe, holdPipe, makePipe, readerHolds, untilHeld } from "../pipes.ts";
import { writePlugin } from "../plugins/support.ts";

type Principal = { readonly kind: "server" };

/**
 * A loaded server with the web surface's build of `entry` (its scripts objects served), and a cleanup; with `memo`, its
 * base bundle through it.
 */
async function surface(entry: string, memo?: BuildMemo) {
	const root = join(await tempDir(), "plugins");
	await mkdir(root);
	const server = createHost<Principal>({
		address: hostKind("server")(),
		principal: { kind: "server" },
		onError: () => {},
	});
	const plugins = createPlugins(
		{ roots: [root], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
		context,
	);
	const building = new SurfaceBuild(
		"browser",
		WEB_PREFIX,
		{ kind: "web", entry, resolution: { conditions: [] }, plugins, memo },
		context,
	);
	await server.load([{ name: "chord.web", facet: scriptsFacet<Principal>("web", building) }], context);
	const close = async () => {
		building.close();
		await server.close(context);
		plugins.close();
	};
	return { server, plugins, building, close, root };
}

/** A directory with `files`, its `main.ts` the entry. */
async function project(files: Readonly<Record<string, string>>): Promise<{ dir: string; entry: string }> {
	const dir = await tempDir();
	for (const [name, text] of Object.entries(files)) await writeFile(join(dir, name), text);
	return { dir, entry: join(dir, "main.ts") };
}

/** Runs the surface's step once with `context`. */
async function step(building: SurfaceBuild, plugins: Plugins, stepContext = context) {
	return building.step("web").reload(await plugins.build([], context), stepContext);
}

/** Whether `promise` is still pending after 300 ms. */
async function pending(promise: Promise<unknown>): Promise<boolean> {
	const later = Symbol("pending");
	const settled = await Promise.race([
		promise.then(
			() => undefined,
			() => undefined,
		),
		new Promise((resolve) => setTimeout(() => resolve(later), 300)),
	]);
	return settled === later;
}

describe("one shared first build", () => {
	it("builds once for every waiter; a scripts holder sees building, then the first set, with nothing pushed", async () => {
		const { entry } = await project({ "main.ts": "globalThis.started = true;\n" });
		const { server, building, close } = await surface(entry);
		try {
			const scripts = await server.get(WebScripts, {}, context);
			const seen: ScriptsState[] = [scripts.scripts.value];
			(await scripts.scripts.watch(context)).start(async (call) => {
				if (call.kind === "value") seen.push(call.value);
			});
			expect(building.built).toBeUndefined();
			const [first, second] = await Promise.all([building.build(), building.build()]);
			expect(second).toEqual(first);
			const base = first.kind === "built" ? first.base : "";
			expect(base).toMatch(/^[0-9a-f]{16}$/);
			expect(building.built).toEqual(first);
			await waitFor(() => expect(seen.map((state) => state.kind)).toEqual(["building", "built"]));
			expect(seen[1]).toMatchObject({ set: { base } });
			expect((await building.file(`${WEB_PREFIX}base.${base}.js`, null)).kind).not.toBe("error");
			scripts.release();
		} finally {
			await close();
		}
	});
});

describe("a rollout step during the first build", () => {
	it.skipIf(process.platform !== "linux")(
		"stops waiting at its context's abort, before the build ends; the build goes on for everyone else",
		async () => {
			const { dir, entry } = await project({ "main.ts": 'import "./held.ts";\nglobalThis.started = true;\n' });
			makePipe(join(dir, "held.ts"));
			const { plugins, building, close } = await surface(entry);
			try {
				const controller = new AbortController();
				const running = step(building, plugins, withAbortSignal(controller.signal, context));
				expect(await pending(running)).toBe(true);
				controller.abort(new Error("cancel Apply"));
				await expect(running).rejects.toThrow("cancel Apply");
				expect(building.built).toBeUndefined();
				const feeding = feedPipe(join(dir, "held.ts"), "export {};");
				expect((await building.build()).kind).toBe("built");
				await feeding.stop();
			} finally {
				await close();
			}
		},
	);
});

describe("rollouts during the first build", () => {
	it.skipIf(process.platform !== "linux")(
		"each step publishes the set its rollout applied, read before it waits for the build",
		async () => {
			const { dir, entry } = await project({ "main.ts": 'import "./held.ts";\nglobalThis.v = 1;\n' });
			const held = holdPipe(join(dir, "held.ts"));
			const { plugins, building, close, root } = await surface(entry);
			try {
				const write = (version: number) =>
					writePlugin(root, "p", { "web.ts": `export default { v: ${version} };` });
				await write(1);
				const first = building.build();
				await untilHeld(join(dir, "held.ts"));
				// The first set (made beside the held base build) is v1 before the edits: its build reads the file first.
				await plugins.scripts("web", context);
				await write(2);
				const older = plugins.rollout([building.step("web")], await plugins.build(["p"], context), context);
				await write(3);
				const newer = plugins.rollout([building.step("web")], await plugins.build(["p"], context), context);
				held.release("export {};");
				await first;
				const [a, b] = await Promise.all([older, newer]);
				const changed = (result: typeof a) =>
					result.steps[0]?.hosts[0]?.kind === "reloaded" ? result.steps[0].hosts[0].report.plugins.changed : [];
				// The older rollout's step publishes its own build (v2), then the newer one's (v3): each a change.
				expect([changed(a), changed(b)]).toEqual([["p"], ["p"]]);
			} finally {
				held.close();
				await close();
			}
		},
	);
});

describe("a failed first build", () => {
	it("answers 503 and fails its step's host; the scripts object shows it building (a restart builds again)", async () => {
		const { entry } = await project({ "main.ts": "export const broken = ;\n" });
		const { server, plugins, building, close } = await surface(entry);
		try {
			expect(await building.file(`${WEB_PREFIX}base.0.js`, null)).toEqual({ kind: "error", status: 503 });
			const outcome = await building.build();
			expect(outcome.kind === "failed" ? String(outcome.error) : outcome).toMatch(/Unexpected ";"/);
			const { hosts } = await step(building, plugins);
			expect(hosts).toMatchObject([{ host: "web", error: { message: expect.stringMatching(/Unexpected ";"/) } }]);
			const scripts = await server.get(WebScripts, {}, context);
			expect(scripts.scripts.value).toEqual({ kind: "building" });
			scripts.release();
		} finally {
			await close();
		}
	});
});

describe("the close", () => {
	it.skipIf(process.platform !== "linux")(
		"kills the build's child under way; the build fails (ERNDL-1243 round 2, must 3)",
		async () => {
			const { dir, entry } = await project({ "main.ts": 'import "./held.ts";\nglobalThis.v = 1;\n' });
			const held = holdPipe(join(dir, "held.ts"));
			const { building, close } = await surface(entry);
			const built = building.build();
			await untilHeld(join(dir, "held.ts"));
			await close();
			await waitFor(() => expect(readerHolds(join(dir, "held.ts"))).toBe(false));
			held.close();
			expect((await built).kind).toBe("failed");
		},
	);
});

describe("a build memo", () => {
	it("gives a second surface the first one's base bundle", async () => {
		const { dir, entry } = await project({ "main.ts": "globalThis.started = true;\n" });
		const memo = new BuildMemo({ under: [dir] });
		const first = await surface(entry, memo);
		const second = await surface(entry, memo);
		try {
			const [one, two] = [await first.building.build(), await second.building.build()];
			if (one.kind !== "built" || two.kind !== "built") throw new Error("a build failed");
			expect(two.base).toBe(one.base);
			// The same bundle: its record is the same object.
			expect(two.inputs).toBe(one.inputs);
		} finally {
			await first.close();
			await second.close();
		}
	});

	it("builds a surface's base again when its process's conditions changed (NODE_OPTIONS, no conditions given)", async () => {
		const dir = await tempDir();
		await mkdir(join(dir, "node_modules", "dep"), { recursive: true });
		await writeFile(join(dir, "main.ts"), 'import { v } from "dep"; console.log(v);');
		await writeFile(
			join(dir, "node_modules", "dep", "package.json"),
			JSON.stringify({ name: "dep", exports: { special: "./a.js", default: "./b.js" } }),
		);
		await writeFile(join(dir, "node_modules", "dep", "a.js"), 'export const v = "alpha";');
		await writeFile(join(dir, "node_modules", "dep", "b.js"), 'export const v = "bravo";');
		const plugins = createPlugins(
			{ roots: [], kinds: { web: { platform: "browser", hostPackages: [] } }, onError: () => {} },
			context,
		);
		const saved = process.env.NODE_OPTIONS;
		/** The base hash a web surface on `entry` builds, through `memo` when given. */
		const base = async (memo?: BuildMemo) => {
			const web = webSurface({ entry: join(dir, "main.ts"), plugins, memo, routes: false }, context);
			try {
				const built = await web.build();
				if (built.kind !== "built") throw built.error;
				return built.base;
			} finally {
				web.close();
			}
		};
		try {
			const memo = new BuildMemo({ under: [dir] });
			const first = await base(memo);
			process.env.NODE_OPTIONS = `${saved ?? ""} --conditions=special`;
			const want = await base();
			expect(want).not.toBe(first);
			expect(await base(memo)).toBe(want);
		} finally {
			plugins.close();
			if (saved === undefined) delete process.env.NODE_OPTIONS;
			else process.env.NODE_OPTIONS = saved;
		}
	});

	it("fails a surface closed while it waits for another's base build; that build goes on", async () => {
		const { dir, entry } = await project({ "main.ts": "globalThis.started = true;\n" });
		const memo = new BuildMemo({ under: [dir] });
		const request = { entry, platform: "browser", prefix: WEB_PREFIX, resolution: { conditions: [] } } as const;
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = memo.base(
			request,
			async () => {
				started.resolve();
				await finish.promise;
				return buildBase(entry, "browser", WEB_PREFIX, request.resolution, context);
			},
			context,
		);
		await started.promise;
		const { building, close } = await surface(entry, memo);
		try {
			const built = building.build();
			await new Promise<void>((resolve) => setImmediate(resolve));
			building.close();
			expect((await built).kind).toBe("failed");
			finish.resolve();
			expect((await owner).hash).toMatch(/^[0-9a-f]{16}$/);
		} finally {
			finish.resolve();
			await close();
		}
	});

	// Astra, worker bases round 3: the memo's admission ran after a turn of file system calls, so a lookup asked before
	// the close found the owner's build already kept and answered it.
	it("fails a surface closed while it waits for another's base build that settles in the same turn", async () => {
		const { dir, entry } = await project({ "main.ts": "globalThis.started = true;\n" });
		const memo = new BuildMemo({ under: [dir] });
		const request = { entry, platform: "browser", prefix: WEB_PREFIX, resolution: { conditions: [] } } as const;
		const base = await buildBase(entry, "browser", WEB_PREFIX, request.resolution, context);
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const owner = memo.base(
			request,
			async () => {
				started.resolve();
				await finish.promise;
				return base;
			},
			context,
		);
		await started.promise;
		const { building, close, plugins } = await surface(entry, memo);
		// The kind's set made first: only the base's wait can fail the build at the close.
		await plugins.scripts("web", context);
		try {
			const built = building.build();
			building.close();
			finish.resolve();
			expect(await owner).toBe(base);
			expect((await built).kind).toBe("failed");
		} finally {
			finish.resolve();
			await close();
		}
	});
});
