// The Plugins page's Restart (`plugins-page.tsx`, `pi.control.plugins`' `restart()`) end to end: a copy of Pi Roam
// (`test/copied.ts`) whose base files a case edits, its owner signed in in a browser through the owner link, the
// chrome's Plugins app open. Under `pi-roam server` (no supervisor: a restart would only stop it) an edited base file
// is named in the "Restart needed" row before any apply, and no Restart is offered; What changed says which file, alone,
// beside a change of the device policy, and beside what an Apply would take. Under `pi-roam start` (its
// supervisor) the row has Restart, which asks first in the one confirm; confirmed, the server answers and restarts (a
// new server pid), and the page comes back on the new base: reloaded (the page's base changed), the row gone. Phone
// (400 px) and desktop (1300 px), with screenshots of the row and the confirm. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP, Browser, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type CopiedApp, copyApp } from "../../../test/copied.ts";
import { askServer } from "../../../test/local-socket.ts";
import { supervisedPi } from "../../../test/supervised.ts";
import { homeEnv, launch } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: a copied Pi Roam launched, its page built, its bases scanned,
 * and in the supervised cases a restart building them again (ERNDL-1516; ERNDL-1515 would cut the work). A hang still
 * fails it.
 */
const BUILDS = { timeout: 600_000 };

/** How long a socket ask waits: as long as the case may (past its time an ask answers `silent`). */
const ASK_MS = BUILDS.timeout;

/** The widths the shots are taken at. */
const PHONE: Viewport = { width: 400, height: 844, phone: true };
const DESKTOP: Viewport = { width: 1300, height: 900, phone: false };

/** Where the shots go: `PI_ROAM_SHOTS`, else `/tmp/pi-roam-shots/`. */
const SHOTS = process.env.PI_ROAM_SHOTS ?? "/tmp/pi-roam-shots";

/** The Plugins page, the chrome's Plugins app at home. */
const PLUGINS_PAGE = "/?app=pi.chrome.plugins";

/** The page's base file a case edits: an edit is "restart needed", and a restart reloads open pages. */
const PAGE_BASE = "src/web/page.tsx";

/** Whether `selector` matches something on the page. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

let copy: CopiedApp;

/** Where the copy reads the machine's device policy: a folder of the test's, in the place of the system's. */
let policy: string;

before(async () => {
	copy = await copyApp();
	policy = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plugins-policy-")));
	const places = join(copy.app, "src/config/places.ts");
	const own = `{ kind: "system", folder: ${JSON.stringify(policy)}, store: { kind: "none" }, rules: piOwners(process.getuid!(), process.getgid!()) }`;
	const source = await readFile(places, "utf8");
	const asked = "admin: AdminPlaces = adminPlacesOn(process.platform)";
	assert.ok(source.includes(asked), "the default place of the device policy");
	await writeFile(places, source.replace(asked, `admin: AdminPlaces = ${own}`));
});

after(async () => {
	await copy.remove();
	await rm(policy, { recursive: true, force: true });
});

/** A plugin of the owner's own, and a server facet that does nothing. */
const NOTE = JSON.stringify({ name: "acme.note", version: "1.0.0", title: "Note", description: "Notes" });
const NOTHING = 'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n';

/** Cases on the copy, one after another: each edits its base and puts it back. */
let cases = 0;

/** A new data directory of the case's own (its remover the case's: `supervisedPi`'s teardown, or `t.after`). */
async function dataDirOf(): Promise<string> {
	const dataDir = join(tmpdir(), `pi-roam-plugins-restart-${process.pid}-${++cases}`);
	await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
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

/**
 * A browser at `viewport` signed in as the owner through `link` (an owner link), on the Plugins page; `closing` takes
 * its close (the Pi's teardown runs it first).
 */
async function ownersPage(
	closing: (close: () => Promise<void>) => void,
	origin: string,
	link: string,
	viewport: Viewport,
): Promise<Browser> {
	const browser = await Browser.start();
	closing(() => browser.close());
	const url = new URL(link, origin);
	await browser.size(viewport);
	await browser.open(`${origin}${url.pathname}${url.search}${url.hash}`);
	await browser.wait(present("[data-account], [data-place]"));
	await browser.open(`${origin}${PLUGINS_PAGE}`);
	await browser.wait(present("[data-chrome-plugins]"));
	return browser;
}

describe("the Plugins page's Restart", { skip: BROWSER_SKIP }, () => {
	it("names an edited base file under `pi-roam server` and offers no Restart there", BUILDS, async (t) => {
		const dataDir = await dataDirOf();
		const note = join(dataDir, "plugins", "note");
		await mkdir(note);
		await writeFile(join(note, "plugin.json"), NOTE);
		await writeFile(join(note, "server.ts"), NOTHING);
		const server = await launch(copy.command, dataDir, await homeEnv(t));
		// The foreground server stops by its handle, then its data goes.
		t.after(async () => {
			await server.stop();
			await rm(dataDir, { recursive: true, force: true });
		});
		const link = await askServer(dataDir, { kind: "command", name: "owner-link" }, ASK_MS);
		assert.ok(
			link.kind === "answered" && link.answer.kind === "answer" && typeof link.answer.value === "string",
			JSON.stringify(link),
		);
		const browser = await ownersPage(
			(close) => t.after(close),
			`http://127.0.0.1:${server.port}`,
			link.answer.value,
			DESKTOP,
		);
		assert.equal(await browser.evaluate(present("[data-chrome-plugins-restart]")), false);
		await editPageBase(t);
		await browser.wait(present("[data-chrome-plugins-restart]"));
		assert.equal(
			await browser.evaluate(present("[data-chrome-plugins-restart-go]")),
			false,
			"no Restart without a supervisor",
		);
		// What changed says which file, alone, then beside a changed device policy.
		const sheet = "[data-chrome-plugins-restart-sheet]";
		const said = () =>
			browser.evaluate<string>(`document.querySelector(${JSON.stringify(sheet)})?.textContent ?? ""`);
		await browser.click("[data-chrome-plugins-restart-row]");
		await browser.wait(present(sheet));
		const alone = await said();
		assert.ok(alone.includes(PAGE_BASE), alone);
		assert.ok(!alone.includes("Device policy changed"), alone);
		await writeFile(join(policy, "pi.json"), JSON.stringify({ plugins: { deny: ["acme.note"] } }), { mode: 0o600 });
		t.after(() => rm(join(policy, "pi.json"), { force: true }));
		await browser.wait(present("[data-chrome-plugins-policy-changed]"));
		const both = await said();
		assert.ok(both.includes(PAGE_BASE), both);
		assert.ok(both.includes(`Device policy changed: deny (${join(policy, "pi.json")})`), both);
		// And beside what an Apply would take.
		assert.equal(await browser.evaluate(present("[data-chrome-plugins-change]")), false, "nothing to apply yet");
		await writeFile(join(note, "server.ts"), `${NOTHING}// edited\n`);
		await browser.wait(present('[data-chrome-plugins-change="note"]'));
		assert.equal(
			await browser.evaluate(`document.querySelector('[data-chrome-plugins-change="note"]').textContent`),
			"Notefiles changed",
		);
		assert.ok((await said()).includes(PAGE_BASE), "the restart's file, in the same sheet");
		assert.equal(
			await browser.evaluate(`document.querySelector("[data-chrome-plugins-apply]").textContent`),
			"Apply 1 change",
		);
		assert.deepEqual(browser.errors, []);
	});

	for (const viewport of [PHONE, DESKTOP]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(
			`restarts a supervised server after the owner confirms, the page back on the new base (${form})`,
			BUILDS,
			async (t) => {
				const pi = await supervisedPi(t, copy.command, await dataDirOf(), ASK_MS);
				const before = await pi.serverPid();
				assert.ok(before !== undefined);
				const browser = await ownersPage(pi.closeFirst, pi.origin, pi.link, viewport);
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
					() => pi.serverPid(),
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
