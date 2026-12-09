// The agents' apply and restart end to end (`worker.ts`, `agent-plugins.ts`; target §6): a copy of p4
// (`test/copied.ts`) started as `p4 start`, under its supervisor, with the test model provider in its user root and the
// test's plugin (`test/plugins/agent-restart/`) making one in Pi whose first answer is a script. The owner signs in in a
// browser through the owner link and starts a session on the coding app's start screen; the session's worker (a
// process of the launched server's runner) runs the script. Apply: a worker facet written into the user root after the
// start is applied from the script (the apply reloads the very worker whose script asked for it) and named in the
// answer. Restart: the server restarts (a new server pid) and the worker with it; the restart's call answers on the
// next worker and the run goes on after it. In both the script's one call did not fail and the model's next answer
// reaches the transcript. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BROWSER_SKIP, Browser, DESKTOP, fauxCall } from "@earendil-works/p4/v1/testing";
import { askServer, type ServerStatus } from "../../../src/local-socket.ts";
import { type CopiedApp, copyApp } from "../../../test/copied.ts";
import { homeEnv } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";

const run = promisify(execFile);

/**
 * The guard of the case, CPU-bound: a copied p4 launched under its supervisor, its page built, a worker started, then
 * the restart building and starting them again (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** How long a socket ask waits: as long as the case may (past its time an ask answers `silent`). */
const ASK_MS = BUILDS.timeout;

/** The test's plugin: its command makes the test model provider in Pi with the case's script. */
const AGENT_RESTART = fileURLToPath(new URL("../../../test/plugins/agent-restart/", import.meta.url));

/** What the model says once the run goes on after the restart. */
const AFTER = "Back after the restart.";

/** What the model says after the apply. */
const AFTER_APPLY = "Applied it.";

/** A plugin's worker facet that builds and sets up nothing. */
const WORKER_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

/** Where the shots go: `P4_SHOTS`, else `/tmp/p4-shots/`. */
const SHOTS = process.env.P4_SHOTS ?? "/tmp/p4-shots";

/** Whether `selector` matches something on the page. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

let copy: CopiedApp;

before(async () => {
	copy = await copyApp();
});

after(async () => {
	await copy.remove();
});

/** The pid of the server running on `dataDir`, as `p4 status` reads it; `undefined` while none runs. */
async function serverPid(dataDir: string): Promise<number | undefined> {
	const reply = await askServer(dataDir, { kind: "status" }, ASK_MS);
	if (reply.kind !== "answered") return undefined;
	// The server's answer to `status`.
	const status = reply.answer as ServerStatus;
	return status.kind === "running" ? status.pid : undefined;
}

/** A case's run: its data directory, the server's pid before the turn, and the owner's browser on the session. */
type Ran = { readonly dataDir: string; readonly before: number; readonly browser: Browser };

/**
 * Starts the copy as `p4 start` on a data directory of the case's own with the test model provider answering
 * `script`; once it runs, writes `edits` into its user root (plugins the turn applies); signs the owner in and starts a
 * session on the coding app's start screen at Pi.
 */
async function startedTurn(
	t: { after(fn: () => Promise<void>): void },
	name: string,
	script: readonly string[],
	edits: Readonly<Record<string, string>>,
): Promise<Ran> {
	const dataDir = join(tmpdir(), `p4-agent-${name}-${process.pid}`);
	t.after(() => rm(dataDir, { recursive: true, force: true }));
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
	// The copy's own test model provider, and the test's plugin making one in Pi.
	await cp(join(copy.app, "src/api/v1/faux-model-provider"), join(dataDir, "plugins", "faux-model-provider"), {
		recursive: true,
	});
	await cp(AGENT_RESTART, join(dataDir, "plugins", "agent-restart"), { recursive: true });
	await writeFile(join(dataDir, "agent-restart-script.json"), JSON.stringify(script));
	const env = await homeEnv(t);
	const p4 = async (...args: string[]) =>
		(await run(process.execPath, [...copy.command, ...args, "--dir", dataDir], { env, timeout: ASK_MS })).stdout;
	// Stopped after the case, also when its start failed (its supervisor may run).
	t.after(async () => {
		await p4("stop", "--wait", "5");
	});
	// No `--port`: a free one, kept as the Pi's, so a restarted server listens on it again. Under load a copy's cold first
	// start can pass `p4 start`'s 30 s; its supervisor goes on, and once the server runs `p4 start` prints its link.
	const started = await p4("start").catch(async (error: unknown) => {
		if (!String(error).includes("did not start within")) throw error;
		await eventually(
			() => serverPid(dataDir),
			(pid) => pid !== undefined,
		);
		return p4("start");
	});
	const printed = /port (\d+)\. Open (\S+)$/m.exec(started);
	assert.ok(printed !== null, started);
	const [, port, link] = printed;
	const origin = `http://127.0.0.1:${port}`;
	const setup = await askServer(dataDir, { kind: "command", name: "agent-restart.setup" }, ASK_MS);
	assert.ok(setup.kind === "answered" && setup.answer.kind === "answer", JSON.stringify(setup));
	// The test plugin's answer: Pi's id.
	const { pi } = setup.answer.value as { readonly pi: string };
	const before = await serverPid(dataDir);
	assert.ok(before !== undefined);
	for (const [file, text] of Object.entries(edits)) await writeFile(join(dataDir, "plugins", file), text);
	const browser = await Browser.start();
	t.after(() => browser.close());
	await browser.size(DESKTOP);
	const url = new URL(link!, origin);
	await browser.open(`${origin}${url.pathname}${url.search}${url.hash}`);
	await browser.wait(present("[data-account-menu]"));
	await browser.open(`${origin}/w/${pi}?app=pi.coding.app`);
	const field = "[data-coding-start-composer] [data-message]";
	await browser.wait(present(field));
	await browser.wait(`document.querySelector("[data-sessions-first-login]") === null`);
	// The start screen with its model chosen: a draft typed before can be drawn again empty.
	await browser.wait(`document.querySelector("[data-coding-start-composer]")?.innerText.includes("faux-1") === true`);
	await browser.type(field, "Go");
	await browser.wait(`document.querySelector(${JSON.stringify(field)})?.textContent.includes("Go") === true`);
	await browser.click("[data-coding-start-composer] [data-composer-send]");
	await browser.wait(present("[data-coding-session] [data-composer]"));
	return { dataDir, before, browser };
}

/**
 * Waits for the model's `last` answer in the transcript and the tool's own row (`card`, its card's words: the call is
 * `standalone`); the script's calls as its card counts them.
 */
async function ranThrough(browser: Browser, last: string, card: string, shot: string): Promise<string> {
	for (const said of [last, card])
		await browser.wait(
			`document.querySelector("[data-coding-session]")?.innerText.includes(${JSON.stringify(said)}) === true`,
		);
	await browser.screenshot(join(SHOTS, shot));
	await browser.click("[data-transcript-activity]");
	await browser.wait(present("[data-transcript-script-calls]"));
	return browser.evaluate<string>(`document.querySelector("[data-transcript-script-calls]").textContent`);
}

describe("the agents' apply and restart in a real session", { skip: BROWSER_SKIP }, () => {
	it(
		"applies a plugin edited in the user root from a session's script; its own worker reloads meanwhile",
		BUILDS,
		async (t) => {
			const code = `
			const { plugins } = await tools.pi__control__plugins__apply({});
			if (!plugins.includes("edited")) throw new Error("not applied: " + plugins.join(", "));
		`;
			// A worker facet: the apply reloads the session's worker too, the one whose script asked for it.
			const edits = { "edited.worker.ts": WORKER_OK };
			const { browser } = await startedTurn(t, "apply", [fauxCall("codemode", { code }), AFTER_APPLY], edits);
			assert.equal(await ranThrough(browser, AFTER_APPLY, "Applied plugin changes", "agent-apply.png"), "1 call");
		},
	);

	it("restarts a supervised server from a session's script, and the run goes on after it", BUILDS, async (t) => {
		const script = [fauxCall("codemode", { code: "return await tools.pi__control__plugins__restart({});" }), AFTER];
		const { dataDir, before, browser } = await startedTurn(t, "restart", script, {});
		await eventually(
			() => serverPid(dataDir),
			(pid) => pid !== undefined && pid !== before,
		);
		// The script's one call, the restart, answered after it (run again on the next worker), not failed.
		assert.equal(await ranThrough(browser, AFTER, "Restarted the server", "agent-restart.png"), "1 call");
	});
});
