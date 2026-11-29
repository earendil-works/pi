// Tests of a surface's build (`surface-build.ts`; owner decision "A" on startup cost): one build shared by every
// waiter, the scripts object following the build's state (building, then each set: nothing pushed; ERNDL-1294, Q-11),
// a rollout step's wait bounded by its context while the build goes on, a failed build answering 503 and failing its
// step, and the close killing the build's child (ERNDL-1243 round 2, must 3).

import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { hostKind } from "../../../src/contracts/index.ts";
import { createHost } from "../../../src/host/index.ts";
import { type ScriptsState, WebScripts } from "../../../src/index.ts";
import { createPlugins, type Plugins } from "../../../src/node/plugins/index.ts";
import { scriptsFacet } from "../../../src/node/surfaces/current.ts";
import { WEB_PREFIX } from "../../../src/node/surfaces/index.ts";
import { SurfaceBuild } from "../../../src/node/surfaces/surface-build.ts";
import { tempDir } from "../app/support.ts";
import { feedPipe, holdPipe, makePipe, readerHolds, untilHeld } from "../pipes.ts";
import { writePlugin } from "../plugins/support.ts";

type Principal = { readonly kind: "server" };

/** A loaded server with the web surface's build of `entry` (its scripts objects served), and a cleanup. */
async function surface(entry: string) {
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
		{ kind: "web", entry, resolution: { conditions: [] }, plugins },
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
			await vi.waitFor(() => expect(seen.map((state) => state.kind)).toEqual(["building", "built"]));
			expect(seen[1]).toMatchObject({ set: { base } });
			expect((await building.file(`${WEB_PREFIX}base.${base}.js`)).kind).not.toBe("error");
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
		30_000,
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
					writePlugin(root, "p", "@test/p", { "web.ts": `export default { v: ${version} };` });
				await write(1);
				const first = building.build();
				await untilHeld(join(dir, "held.ts"));
				// The first set (made beside the held base build) is v1 before the edits: its build reads the file first.
				await plugins.scripts("web", context);
				await write(2);
				const older = plugins.rollout([building.step("web")], await plugins.build(["@test/p"], context), context);
				await write(3);
				const newer = plugins.rollout([building.step("web")], await plugins.build(["@test/p"], context), context);
				held.release("export {};");
				await first;
				const [a, b] = await Promise.all([older, newer]);
				const changed = (result: typeof a) =>
					result.steps[0]?.hosts[0]?.kind === "reloaded" ? result.steps[0].hosts[0].report.plugins.changed : [];
				// The older rollout's step publishes its own build (v2), then the newer one's (v3): each a change.
				expect([changed(a), changed(b)]).toEqual([["@test/p"], ["@test/p"]]);
			} finally {
				held.close();
				await close();
			}
		},
		30_000,
	);
});

describe("a failed first build", () => {
	it("answers 503 and fails its step's host; the scripts object shows it building (a restart builds again)", async () => {
		const { entry } = await project({ "main.ts": "export const broken = ;\n" });
		const { server, plugins, building, close } = await surface(entry);
		try {
			expect(await building.file(`${WEB_PREFIX}base.0.js`)).toEqual({ kind: "error", status: 503 });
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
			await vi.waitFor(() => expect(readerHolds(join(dir, "held.ts"))).toBe(false), { timeout: 5_000 });
			held.close();
			expect((await built).kind).toBe("failed");
		},
		30_000,
	);
});
