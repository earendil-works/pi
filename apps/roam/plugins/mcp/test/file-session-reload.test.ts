// The servers of the machine's `mcp.json` under a lock on Pi's MCP files from the Pi's own `pi.json`, across a reload
// of the mcp plugin's worker facet while a session works (a copy of the plugin edited and applied, `kindE2E`, the
// harness given the new facet; This device's real environment in a folder of the case's own): locked off, the file's
// server stops; after the reload, none starts again and a script still runs; the lock turned to on, its tools answer
// again through the reloaded facet.
// roam-test: heavy (applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { ids, TEST_MODEL_PROVIDER, type TestHarness, testHarness, within } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { harnessBuiltIns } from "../../../test/support.ts";
import { kindE2E } from "../../../test/things/kind-e2e.ts";
import { lockedOn } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { McpFilesKind } from "../files-kind.ts";

/** The environments plugin's folder: its worker facet gives the session This device's environment. */
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

/** The fake server as a program. */
const PROGRAM = fileURLToPath(new URL("./stdio-server.ts", import.meta.url));

/**
 * The guard of a case whose work is builds: its reload builds and applies the mcp plugin (about a minute under the
 * gates' load, as backup's reload case measures). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

describe("an mcp.json server under a lock, across a reload of the mcp worker facet", () => {
	it(
		"stays stopped while locked off after the reload, and answers again once the lock turns it on",
		BUILDS,
		async () => {
			const folder = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-mcp-reload-")));
			const home = process.env.HOME;
			// This device resolves `~` with the home of the process.
			process.env.HOME = join(folder, "home");
			const pids = join(folder, "pids");
			await mkdir(join(folder, "home/.config/pi"), { recursive: true });
			await mkdir(pids);
			await mkdir(join(folder, "work"));
			const fake = { command: process.execPath, args: [PROGRAM, "--pids", pids] };
			await writeFile(join(folder, "home/.config/pi/mcp.json"), JSON.stringify({ mcpServers: { fake } }));
			const e = await kindE2E(["mcp"], context, [TEST_MODEL_PROVIDER], {
				leaveOut: harnessBuiltIns(),
				bases: "installed",
			});
			let h: TestHarness | undefined;
			try {
				const { t } = e;
				const machine = await t.host.root(async (ctx) => {
					const one = await ctx.get(OneThing, { kind: ThisDevice.name });
					return ids.thing(await until(one.thing, (id) => id !== "", within("This device", ctx)), ThisDevice);
				}, context);
				const location = { machine, folder: ids.folder(join(folder, "work")) };
				const session = await testHarness(t, { plugins: [join(e.root, "mcp"), ENVIRONMENTS], location }, context);
				h = session;
				/** The fake servers still running. */
				const alive = async () =>
					(await readdir(pids)).map(Number).filter((pid) => {
						try {
							process.kill(pid, 0);
							return true;
						} catch {
							return false;
						}
					});
				/** Runs `code` as a script of the agents' next turn: its value's text, or its error's. */
				const script = async (code: string) => {
					session.respond([
						fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
						fauxAssistantMessage([fauxText("ok")]),
					]);
					assert.equal((await session.ask("go", context)).status, "done");
					const { isError, text } = session
						.results()
						.filter(({ tool }) => tool === "codemode")
						.at(-1)!;
					return { isError, text };
				};
				const echo = () =>
					eventually(
						() => script(`return { result: await tools.mcp__fake__echo({ text: "hi" }) };`),
						(answer) => !answer.isError,
					);
				/** Locks Pi's MCP files with the machine's file `on`. */
				const lock = (on: boolean) =>
					writeFile(
						join(t.dataDir, "pi.json"),
						JSON.stringify({ kinds: { [McpFilesKind.name]: { value: { machineFile: on }, lock: true } } }),
						{ mode: 0o600 },
					);
				await echo();
				await lock(false);
				await lockedOn(t.host, McpFilesKind.name, "locked off");
				await eventually(alive, (now) => now.length === 0);
				await e.reload("mcp", "worker.ts");
				await session.reload(context);
				assert.equal((await script("return { ok: true };")).isError, false, "a script still runs");
				assert.deepEqual(await alive(), [], "none started again after the reload");
				assert.ok(
					!(session.sections().get("codemode") ?? "").includes("mcp__fake"),
					"no tools of the file's server",
				);
				await lock(true);
				await echo();
				assert.deepEqual(t.errors, []);
			} finally {
				try {
					await h?.close(context);
				} finally {
					await e.close();
					if (home === undefined) delete process.env.HOME;
					else process.env.HOME = home;
					await rm(folder, { recursive: true, force: true });
				}
			}
		},
	);
});
