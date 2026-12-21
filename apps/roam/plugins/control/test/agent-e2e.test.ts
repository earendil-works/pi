// The agents' apply and restart end to end (`worker.ts`, `agent-plugins.ts`; target §6): a copy of Pi Roam
// (`test/copied.ts`) started as `pi-roam start`, under its supervisor, with the test model provider in its user root
// and the test's plugin (`test/plugins/agent-restart/`) making one in Pi whose first answer is a script. The owner
// signs in in a browser through the owner link and starts a session on the coding app's start screen; the session's
// worker (a process of the launched server's runner) runs the script. Apply: a worker facet written into the user root
// after the start is applied from the script (the apply reloads the very worker whose script asked for it) and named in
// the answer. Restart: the server restarts (a new server pid) and the worker with it; the restart's call answers on the
// next worker and the run goes on after it. In both the script's one call did not fail and the model's next answer
// reaches the transcript. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { cp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BROWSER_SKIP, Browser, callAnswer, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type CopiedApp, copyApp } from "../../../test/copied.ts";
import { askServer } from "../../../test/local-socket.ts";
import { type SupervisedPi, supervisedPi } from "../../../test/supervised.ts";
import { manifestOf, written } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { olderBase } from "./older-base.ts";

/**
 * The guard of the case, CPU-bound: a copied Pi Roam launched under its supervisor, its page built, a worker started,
 * then the restart building and starting them again (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** How long a socket ask waits: as long as the case may (past its time an ask answers `silent`). */
const ASK_MS = BUILDS.timeout;

/** The test's plugin: its command makes the test model provider in Pi with the case's script. */
const AGENT_RESTART = fileURLToPath(new URL("../../../test/plugins/agent-restart/", import.meta.url));

/** What the model says once the run goes on after the restart. */
const AFTER = "Back after the restart.";

/** What the model says after a refused restart. */
const REFUSED = "Not restarted.";

/** What the model says after the apply. */
const AFTER_APPLY = "Applied it.";

/** A plugin's worker facet that builds and sets up nothing. */
const WORKER_OK = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** Where the shots go: `PI_ROAM_SHOTS`, else `/tmp/pi-roam-shots/`. */
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots";

/** Whether `selector` matches something on the page. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

let copy: CopiedApp;

before(async () => {
	copy = await copyApp();
});

after(async () => {
	await copy.remove();
});

/** A case's run: its Pi, the server's pid before the turn, and the owner's browser on the session. */
type Ran = { readonly pi: SupervisedPi; readonly before: number; readonly browser: Browser };

/**
 * Starts the copy (`from`, the file's own unless given) as `pi-roam start` (`supervisedPi`: its ordered teardown) on a data
 * directory of the case's own with the test model provider answering `script`; once it runs, writes `edits` into its
 * user root (plugins the turn applies); signs the owner in and starts a session on the coding app's start screen at Pi.
 */
async function startedTurn(
	t: { after(fn: () => Promise<void>): void },
	name: string,
	script: readonly string[],
	edits: Readonly<Record<string, string>>,
	from: CopiedApp = copy,
): Promise<Ran> {
	const dataDir = join(tmpdir(), `pi-roam-agent-${name}-${process.pid}`);
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
	// The copy's own test model provider, one of its shipped plugins (it is named `pi.test-model-provider`, a name only
	// Pi's own plugins take), and the test's plugin making one in Pi.
	await cp(
		join(from.app, "src/api/v1/testing/faux-model-provider"),
		join(from.app, "plugins", "faux-model-provider"),
		{
			recursive: true,
		},
	);
	await cp(AGENT_RESTART, join(dataDir, "plugins", "agent-restart"), { recursive: true });
	await writeFile(join(dataDir, "agent-restart-script.json"), JSON.stringify(script));
	const pi = await supervisedPi(t, from.command, dataDir, ASK_MS);
	const setup = await askServer(dataDir, { kind: "command", name: "agent-restart.setup" }, ASK_MS);
	assert.ok(setup.kind === "answered" && setup.answer.kind === "answer", JSON.stringify(setup));
	// The test plugin's answer: Pi's id.
	const { pi: piId } = setup.answer.value as { readonly pi: string };
	const before = await pi.serverPid();
	assert.ok(before !== undefined);
	for (const [file, text] of Object.entries(edits)) await written(join(dataDir, "plugins", file), text);
	const browser = await Browser.start();
	pi.closeFirst(() => browser.close());
	await browser.size(DESKTOP);
	await browser.open(`${pi.origin}${pi.link}`);
	await browser.wait(present("[data-account]"));
	await browser.open(`${pi.origin}/w/${piId}?app=pi.coding.app`);
	const field = "[data-coding-start-composer] [data-message]";
	await browser.wait(present(field));
	await browser.wait(`document.querySelector("[data-sessions-first-login]") === null`);
	// The start screen with its model chosen: a draft typed before can be drawn again empty.
	await browser.wait(`document.querySelector("[data-coding-start-composer]")?.innerText.includes("faux-1") === true`);
	await browser.type(field, "Go");
	await browser.wait(`document.querySelector(${JSON.stringify(field)})?.textContent.includes("Go") === true`);
	await browser.click("[data-coding-start-composer] [data-composer-send]");
	await browser.wait(present("[data-coding-session] [data-composer]"));
	return { pi, before, browser };
}

/**
 * Rejects once the server restarts a second time (a third server after `before`); once `settled` aborts it stops
 * polling and stays pending. Polls `pi-roam status` as `eventually` does.
 */
async function restartedAgain(pi: SupervisedPi, before: number, settled: AbortSignal): Promise<never> {
	const servers = new Set([before]);
	while (!settled.aborted) {
		const pid = await pi.serverPid();
		if (pid !== undefined) servers.add(pid);
		if (servers.size > 2) throw new Error(`the server restarted again: ${[...servers].join(", ")}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	return new Promise<never>(() => {});
}

/**
 * Checks the tool's item card once the call ends, then waits for the model's `last` answer. Checks the script too:
 * its own assertion can fail after a successful call. Answers the script's call count in the steps view.
 */
async function ranThrough(
	browser: Browser,
	{
		last,
		tool,
		title,
		state,
	}: { readonly last: string; readonly tool: string; readonly title: string; readonly state: string },
	shot: string,
): Promise<string> {
	const card = `[data-coding-session] [data-control-item="${tool}"]`;
	await browser.wait(
		present(
			`${card}:is([data-status="done"], [data-status="error"], [data-status="interrupted"], [data-status="cancelled"])`,
		),
	);
	const words = await browser.text(card);
	assert.equal(await browser.evaluate(present(`${card}[data-status="done"]`)), true, words);
	assert.ok(words.includes(title) && words.includes(state), `expected ${title} and ${state}, got ${words}`);
	await browser.wait(
		`document.querySelector("[data-coding-session]")?.innerText.includes(${JSON.stringify(last)}) === true`,
	);
	await browser.screenshot(join(SHOTS, shot));
	// The run's line opens its steps beside the conversation; the script's step opens to its calls.
	await browser.click("[data-transcript-activity]");
	const step = '[data-transcript-steps] [data-transcript-step="codemode"]';
	await browser.click(`${step} button`);
	await browser.wait(present(`${step} [data-transcript-script]`));
	assert.equal(await browser.evaluate(present(`${step}[data-status="done"]`)), true, await browser.text(step));
	return browser.text(`${step} [data-transcript-script-calls]`);
}

describe("the agents' apply and restart in a real session", { skip: BROWSER_SKIP }, () => {
	it(
		"applies a plugin edited in the user root from a session's script; its own worker reloads meanwhile",
		BUILDS,
		async (t) => {
			const code = `
			const { plugins } = await tools.pi__control__plugins__apply({});
			if (!plugins.includes("edited (edited)")) throw new Error("not applied: " + plugins.join(", "));
		`;
			// A worker facet: the apply reloads the session's worker too, the one whose script asked for it.
			const edits = { "edited/plugin.json": manifestOf("edited"), "edited/worker.ts": WORKER_OK };
			const { browser } = await startedTurn(t, "apply", [callAnswer("codemode", { code }), AFTER_APPLY], edits);
			assert.equal(
				await ranThrough(
					browser,
					{ last: AFTER_APPLY, tool: "pi__control__plugins__apply", title: "Plugin changes", state: "Applied" },
					"agent-apply.png",
				),
				"1 call",
			);
		},
	);

	it("restarts a supervised server from a session's script, and the run goes on after it", BUILDS, async (t) => {
		const script = [callAnswer("codemode", { code: "return await tools.pi__control__plugins__restart({});" }), AFTER];
		const { pi, before, browser } = await startedTurn(t, "restart", script, {});
		await eventually(
			() => pi.serverPid(),
			(pid) => pid !== undefined && pid !== before,
		);
		// The script's one call, the restart, answered after it (run again on the next worker), not failed, and the
		// server restarted once: a rerun asking again would restart it on and on.
		const settled = new AbortController();
		const calls = await Promise.race([
			ranThrough(
				browser,
				{ last: AFTER, tool: "pi__control__plugins__restart", title: "The server", state: "Restarted" },
				"agent-restart.png",
			),
			restartedAgain(pi, before, settled.signal),
		]).finally(() => settled.abort());
		assert.equal(calls, "1 call");
	});

	it(
		"applies on the base before the restart check, and refuses a restart there, saying to restart with pi-roam restart",
		BUILDS,
		async (t) => {
			const older = await copyApp();
			await olderBase(older);
			const code = `
			await tools.pi__control__plugins__apply({});
			await tools.pi__control__plugins__restart({});
		`;
			const { pi, before, browser } = await startedTurn(
				t,
				"older-base",
				[callAnswer("codemode", { code }), REFUSED],
				{},
				older,
			).finally(() => t.after(() => older.remove()));
			const shown = (said: string) =>
				`document.querySelector("[data-coding-session]")?.innerText.includes(${JSON.stringify(said)}) === true`;
			await browser.wait(`${shown("Restart failed")} && ${shown(REFUSED)}`);
			await browser.screenshot(join(SHOTS, "agent-restart-older-base.png"));
			// Only the step keeps the failed call's error after the script ends.
			assert.ok(
				await browser.evaluate(present('[data-control-item="pi__control__plugins__apply"][data-status="done"]')),
				"the apply ran",
			);
			await browser.click("[data-transcript-activity]");
			await browser.click('[data-transcript-steps] [data-transcript-step="codemode"] button');
			const restart = '[data-transcript-nested="pi__control__plugins__restart"]';
			await browser.click(`${restart} button`);
			const rows = await browser.evaluate<string>(`document.querySelector('${restart}').textContent`);
			assert.match(rows, /older base than its control plugin/, "the restart refused, saying why");
			assert.match(rows, /pi-roam restart/, "and what to run");
			assert.equal(await pi.serverPid(), before, "the server still runs");
		},
	);
});
