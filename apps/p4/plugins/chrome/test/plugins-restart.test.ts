// The Plugins page's Restart (`plugins-page.tsx`, `pi.control.plugins`' `restart()`) end to end: a copy of p4
// (`test/copied.ts`) whose base files a case edits, its owner signed in in a browser through the owner link, the coding
// app's Plugins page open. Under `p4 server` (no supervisor: a restart would only stop it) an edited base file is named
// in the "Restart needed" row before any apply, and no Restart is offered. Under `p4 start` (its supervisor) the row
// has Restart, which asks first in the one confirm; confirmed, the server answers and restarts (a new server pid), and
// the page comes back on the new base: reloaded (the page's base changed), the row gone. Phone (400 px) and desktop
// (1300 px), with screenshots of the row and the confirm. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { promisify } from "node:util";
import { BROWSER_SKIP, Browser, type Viewport } from "@earendil-works/p4/v1/testing";
import { askServer, type ServerStatus } from "../../../src/local-socket.ts";
import { type CopiedApp, copyApp } from "../../../test/copied.ts";
import { homeEnv, launch } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";

const run = promisify(execFile);

/**
 * The guard of a case whose work is builds, CPU-bound: a copied p4 launched, its page built, its bases scanned, and in
 * the supervised cases a restart building them again (ERNDL-1516; ERNDL-1515 would cut the work). A hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** How long a socket ask waits: as long as the case may (past its time an ask answers `silent`). */
const ASK_MS = BUILDS.timeout;

/** The widths the shots are taken at. */
const PHONE: Viewport = { width: 400, height: 844, phone: true };
const DESKTOP: Viewport = { width: 1300, height: 900, phone: false };

/** Where the shots go: `P4_SHOTS`, else `/tmp/p4-shots/`. */
const SHOTS = process.env.P4_SHOTS ?? "/tmp/p4-shots";

/** The Plugins page, in the coding app at home. */
const PLUGINS_PAGE = "/-/~plugins?app=pi.coding.app";

/** The page's base file a case edits: an edit is "restart needed", and a restart reloads open pages. */
const PAGE_BASE = "src/web/page.tsx";

/** Whether `selector` matches something on the page. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

let copy: CopiedApp;

before(async () => {
	copy = await copyApp();
});

after(async () => {
	await copy.remove();
});

/** Cases on the copy, one after another: each edits its base and puts it back. */
let cases = 0;

/** A new data directory of the case's own, removed after it. */
async function dataDirOf(t: { after(fn: () => Promise<void>): void }): Promise<string> {
	const dataDir = join(tmpdir(), `p4-plugins-restart-${process.pid}-${++cases}`);
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
	t.after(() => rm(dataDir, { recursive: true, force: true }));
	return dataDir;
}

/**
 * Edits the copy's page base for the case, so its bundle changes (a page on it marks its document `data-edited`): put
 * back after it.
 */
async function editPageBase(t: { after(fn: () => Promise<void>): void }): Promise<void> {
	const edited = join(copy.app, PAGE_BASE);
	const original = await readFile(edited, "utf8");
	t.after(() => writeFile(edited, original));
	await writeFile(edited, `${original}\ndocument.documentElement.dataset.edited = "";\n`);
}

/** A browser at `viewport` signed in as the owner through `link` (an owner link), on the Plugins page. */
async function ownersPage(
	t: { after(fn: () => Promise<void>): void },
	origin: string,
	link: string,
	viewport: Viewport,
): Promise<Browser> {
	const browser = await Browser.start();
	t.after(() => browser.close());
	const url = new URL(link, origin);
	await browser.size(viewport);
	await browser.open(`${origin}${url.pathname}${url.search}${url.hash}`);
	await browser.wait(present("[data-account-menu], [data-account-sheet], [data-place]"));
	await browser.open(`${origin}${PLUGINS_PAGE}`);
	await browser.wait(present("[data-chrome-plugins]"));
	return browser;
}

/** The pid of the server running on `dataDir`, as `p4 status` reads it; `undefined` while none runs. */
async function serverPid(dataDir: string): Promise<number | undefined> {
	const reply = await askServer(dataDir, { kind: "status" }, ASK_MS);
	if (reply.kind !== "answered") return undefined;
	// The server's answer to `status`.
	const status = reply.answer as ServerStatus;
	return status.kind === "running" ? status.pid : undefined;
}

describe("the Plugins page's Restart", { skip: BROWSER_SKIP }, () => {
	it("names an edited base file under `p4 server` and offers no Restart there", BUILDS, async (t) => {
		const dataDir = await dataDirOf(t);
		const server = await launch(copy.command, dataDir, await homeEnv(t));
		t.after(() => server.stop());
		const link = await askServer(dataDir, { kind: "command", name: "owner-link" }, ASK_MS);
		assert.ok(
			link.kind === "answered" && link.answer.kind === "answer" && typeof link.answer.value === "string",
			JSON.stringify(link),
		);
		const browser = await ownersPage(t, `http://127.0.0.1:${server.port}`, link.answer.value, DESKTOP);
		assert.equal(await browser.evaluate(present("[data-chrome-plugins-restart]")), false);
		await editPageBase(t);
		await browser.wait(present("[data-chrome-plugins-restart]"));
		assert.equal(
			await browser.evaluate(present("[data-chrome-plugins-restart-go]")),
			false,
			"no Restart without a supervisor",
		);
		assert.deepEqual(browser.errors, []);
	});

	for (const viewport of [PHONE, DESKTOP]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(
			`restarts a supervised server after the owner confirms, the page back on the new base (${form})`,
			BUILDS,
			async (t) => {
				const dataDir = await dataDirOf(t);
				const env = await homeEnv(t);
				const p4 = async (...args: string[]) =>
					(await run(process.execPath, [...copy.command, ...args, "--dir", dataDir], { env, timeout: ASK_MS }))
						.stdout;
				// No `--port`: a free one, kept as the Pi's, so the restarted server listens on it again.
				const started = await p4("start");
				t.after(async () => {
					await p4("stop", "--wait", "5");
				});
				const printed = /port (\d+)\. Open (\S+)$/m.exec(started);
				assert.ok(printed !== null, started);
				const [, port, link] = printed;
				const origin = `http://127.0.0.1:${port}`;
				const before = await serverPid(dataDir);
				assert.ok(before !== undefined);
				const browser = await ownersPage(t, origin, link!, viewport);
				assert.equal(await browser.evaluate(present("[data-chrome-plugins-restart-go]")), false);
				await editPageBase(t);
				await browser.wait(present("[data-chrome-plugins-restart-go]"));
				await browser.screenshot(join(SHOTS, `plugins-restart-${form}.png`));
				// A mark on this document: gone once the page reloaded on the new base.
				await browser.evaluate("window.beforeRestart = true");
				await browser.click("[data-chrome-plugins-restart-go]");
				await browser.wait(present("[data-chrome-plugins-restart-confirm] [data-things-confirm-go]"));
				await browser.screenshot(join(SHOTS, `plugins-restart-confirm-${form}.png`));
				await browser.click("[data-chrome-plugins-restart-confirm] [data-things-confirm-go]");
				await eventually(
					() => serverPid(dataDir),
					(pid) => pid !== undefined && pid !== before,
				);
				await browser.wait(
					`window.beforeRestart === undefined && ${present("html[data-edited] [data-chrome-plugins]")}`,
				);
				await browser.wait(
					`${present("[data-chrome-plugins-list]")} && !${present("[data-chrome-plugins-restart]")}`,
				);
				await browser.screenshot(join(SHOTS, `plugins-restarted-${form}.png`));
				assert.deepEqual(browser.errors, []);
			},
		);
	}
});
