// The Plugins tab's "Restart needed" banner (plugins-tab.tsx) end to end: a copy of p4 (`test/copied.ts`) launched as
// `p4 server`, its owner signed in in a browser through the server's owner link, Super Admin's Plugins tab open; an
// edit of one of the copy's base files is named in the banner, with the file, before any apply.

import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BROWSER_SKIP, Browser, DESKTOP } from "@earendil-works/p4/v1/testing";
import { askServer } from "../../../src/local-socket.ts";
import { type CopiedApp, copyApp } from "../../../test/copied.ts";
import { homeEnv, launch } from "../../../test/support.ts";

/**
 * The guard of a case whose work is builds, CPU-bound: a copied p4 launched, its page built, its bases scanned (14 + 13
 * + 9 s alone at load 92, 50 + 44 + over 23 s four at once at load 118) (ERNDL-1516; ERNDL-1515 would cut the work). A
 * hang still fails it.
 */
const BUILDS = { timeout: 600_000 };

/** How long the socket ask waits: as long as the case may (past its time an ask answers `silent`). */
const ASK_MS = BUILDS.timeout;

let copy: CopiedApp;

before(async () => {
	copy = await copyApp();
});

after(async () => {
	await copy.remove();
});

describe("the Plugins tab's restart banner", { skip: BROWSER_SKIP }, () => {
	it("names an edited base file to the owner before any apply (desktop)", BUILDS, async (t) => {
		const dataDir = join(tmpdir(), `p4-restart-banner-${process.pid}`);
		await mkdir(join(dataDir, "plugins"), { recursive: true, mode: 0o700 });
		const server = await launch(copy.command, dataDir, await homeEnv(t));
		const browser = await Browser.start();
		const edited = join(copy.app, "src/worker.ts");
		const original = await readFile(edited, "utf8");
		t.after(async () => {
			await writeFile(edited, original);
			await browser.close();
			await server.stop();
			await rm(dataDir, { recursive: true, force: true });
		});
		const link = await askServer(dataDir, { kind: "command", name: "owner-link" }, ASK_MS);
		assert.ok(
			link.kind === "answered" && link.answer.kind === "answer" && typeof link.answer.value === "string",
			JSON.stringify(link),
		);
		const origin = `http://127.0.0.1:${server.port}`;
		const url = new URL(link.answer.value, origin);
		await browser.size(DESKTOP);
		await browser.open(`${origin}${url.pathname}${url.search}${url.hash}`);
		await browser.wait(`document.querySelector("[data-account-menu]") !== null`);
		await browser.open(`${origin}/-/plugins?app=p4.admin.app`);
		await browser.wait(`document.querySelector("[data-admin-plugins]") !== null`);
		assert.equal(await browser.evaluate(`document.querySelector("[data-admin-restart]") === null`), true);
		await writeFile(edited, `${original}\n// edited\n`);
		await browser.wait(
			`document.querySelector("[data-admin-restart]")?.innerText.includes(${JSON.stringify(edited)}) === true`,
		);
		assert.deepEqual(browser.errors, []);
	});
});
