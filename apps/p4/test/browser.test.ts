// The browser driver (`src/api/v1/browser.ts`) and a page test's start (`src/api/v1/open-page.ts`), on the test page
// probe (`test/plugins/page-probe/`): `openPage` signs the page in (the page shows its root, not "Signed out"); size
// and colour scheme reach the page; a wheel turn scrolls at each corner of the viewport (the window holds it); click
// and type are real input; Back, Forward and reload step through the history as the browser's buttons do; a screenshot
// is written; the page's errors are kept; the close ends browser and server. The process's Chromium (ERNDL-1587): two
// pages at once share no cookies or storage and both have focus; a closed page's context is gone and the next page
// works; one Chromium serves a process's pages, a new one starts once it died, and each one's profile is removed by the
// file's end (`test/process-chromium/`, run as a test file of its own).
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
} from "@earendil-works/p4/v1/testing";
import { eventually } from "./until.ts";

const PROBE = "test/plugins/page-probe";
const ANNA = { kind: "person", person: ids.person("anna"), name: "Anna" } as const;

/** A page test on the probe as Anna, closed however `fn` ends. */
async function probing(options: Partial<Parameters<typeof openPage>[0]>, fn: (page: OpenedPage) => Promise<void>) {
	const page = await openPage(
		{ plugins: [PROBE], leaveOut: ["chrome"], as: ANNA, viewport: DESKTOP, ...options },
		context,
	);
	try {
		await fn(page);
	} finally {
		await page.close(context);
	}
}

describe("the browser driver", { skip: BROWSER_SKIP }, () => {
	it("opens a page signed in, at the viewport and colour scheme asked for", async () => {
		await probing({ viewport: PHONE, colorScheme: "dark" }, async ({ browser, open }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi"`);
			assert.equal(await browser.evaluate("document.querySelector('.p4-signed-out') === null"), true);
			assert.equal(await browser.evaluate("innerWidth"), PHONE.width);
			assert.equal(await browser.evaluate("matchMedia('(pointer: coarse)').matches"), true, "touch emulated");
			assert.equal(await browser.evaluate("matchMedia('(prefers-color-scheme: dark)').matches"), true);
		});
	});

	// A window smaller than the emulated viewport drops the scrolling of input outside its real page area: a wheel turn
	// low on a desktop page did nothing (Super Admin's session tab test).
	for (const viewport of [DESKTOP, PHONE]) {
		it(`scrolls with a wheel turn at each corner of the viewport (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await probing({ viewport }, async ({ browser, open }) => {
				await open("/w/pi");
				await browser.wait(`document.querySelector("[data-probe]") !== null`);
				await browser.evaluate(`(() => {
					const scroller = document.createElement("div");
					scroller.id = "corners";
					scroller.style.cssText = "position: fixed; inset: 0; overflow: auto; z-index: 1; background: white";
					const content = document.createElement("div");
					content.style.blockSize = "400vh";
					scroller.append(content);
					document.body.append(scroller);
					// Drawn before the first turn: a wheel turn scrolls what the last frame drew.
					return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
				})()`);
				const inset = 4;
				const corners = [
					[inset, inset],
					[viewport.width - inset, inset],
					[inset, viewport.height - inset],
					[viewport.width - inset, viewport.height - inset],
				];
				for (const [x, y] of corners) {
					const before = await browser.evaluate<number>(`document.getElementById("corners").scrollTop`);
					await browser.call("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: 100 });
					await browser.wait(`document.getElementById("corners").scrollTop > ${before}`);
				}
			});
		});
	}

	it("clicks and types as input events; Back, Forward and reload step through the history", async () => {
		await probing({}, async ({ browser, open, origin }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi"`);
			await browser.type("[data-probe-input]", "hello");
			await browser.wait(`document.querySelector("[data-probe-echo]").textContent === "hello"`);
			await browser.click("[data-probe-push]");
			await browser.wait(`location.pathname === "/w/pi/next"`);
			assert.deepEqual((await browser.history()).urls.slice(-2), [`${origin}/w/pi`, `${origin}/w/pi/next`]);
			await browser.back();
			await browser.wait(`document.querySelector("[data-probe-path]").textContent === "/w/pi"`);
			await browser.forward();
			await browser.wait(`document.querySelector("[data-probe-path]").textContent === "/w/pi/next"`);
			await browser.reload();
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi/next"`);
			assert.equal(await browser.text("[data-probe-echo]"), "", "a new document");
			await assert.rejects(browser.forward(), /no history entry/);
		});
	});

	it("writes screenshots and keeps the page's errors", async () => {
		await probing({}, async ({ browser, open, server }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe]") !== null`);
			const shot = join(SHOTS, `browser-test-${process.pid}.png`);
			await browser.screenshot(shot);
			assert.ok((await stat(shot)).size > 0);
			assert.deepEqual(browser.errors, []);
			await browser.click("[data-probe-error]");
			// Console events arrive after the click's own answer.
			await eventually(
				() => browser.errors.join("\n"),
				(logged) => logged.includes("probe: an error"),
			);
			assert.deepEqual(server.errors, [], "the server reported nothing");
		});
	});
});

/** `env` without the variable that makes a process a test file of this one's runner. */
function withoutRunner(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
	const { NODE_TEST_CONTEXT: _, ...rest } = env;
	return rest;
}

/** What `Target.getTargetInfo` says of a page: its browser context. */
type TargetInfo = { readonly targetInfo: { readonly targetId: string; readonly browserContextId: string } };

describe("the process's Chromium", { skip: BROWSER_SKIP }, () => {
	/** A page with an input, served on the loopback: one origin for both pages. */
	async function served<T>(fn: (origin: string) => Promise<T>): Promise<T> {
		const server = createServer((_request, response) => {
			response.setHeader("content-type", "text/html");
			response.end("<!doctype html><input id=field>");
		});
		server.listen(0, "127.0.0.1");
		await once(server, "listening");
		try {
			return await fn(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
		} finally {
			server.close();
		}
	}

	it("gives two pages at once no cookie or storage of the other's, and both the focus", async () => {
		await served(async (origin) => {
			const [a, b] = await Promise.all([Browser.start(), Browser.start()]);
			try {
				await Promise.all([a.open(`${origin}/`), b.open(`${origin}/`)]);
				await a.evaluate(
					`localStorage.setItem("who", "a"); sessionStorage.setItem("who", "a"); document.cookie = "who=a"`,
				);
				assert.deepEqual(
					await b.evaluate(`[localStorage.getItem("who"), sessionStorage.getItem("who"), document.cookie]`),
					[null, null, ""],
				);
				for (const page of [a, b]) {
					await page.click("#field");
					assert.equal(await page.evaluate("document.hasFocus() && document.activeElement.id === 'field'"), true);
				}
				const contexts = await Promise.all(
					[a, b].map(async (page) => ((await page.call("Target.getTargetInfo")) as TargetInfo).targetInfo),
				);
				assert.notEqual(contexts[0]!.browserContextId, contexts[1]!.browserContextId);
			} finally {
				await a.close();
				await b.close();
			}
		});
	});

	it("disposes a closed page's context; the next page works", async () => {
		const a = await Browser.start();
		const { browserContextId } = ((await a.call("Target.getTargetInfo")) as TargetInfo).targetInfo;
		await a.close();
		const b = await Browser.start();
		try {
			const { targetInfos } = (await b.call("Target.getTargets")) as {
				readonly targetInfos: readonly { readonly browserContextId: string }[];
			};
			assert.equal(targetInfos.filter((info) => info.browserContextId === browserContextId).length, 0);
			assert.equal(await b.evaluate("1 + 1"), 2);
		} finally {
			await b.close();
		}
	});

	it("is one per test process, started again once it died, each one's profile removed by the file's end", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-process-chromium-"));
		try {
			const launches = join(dir, "launches");
			const run = spawn(
				process.execPath,
				[
					"--conditions=source",
					"--disable-warning=ExperimentalWarning",
					"--test",
					"--test-timeout=120000",
					"--test-force-exit",
					"test/process-chromium/pages.ts",
				],
				{
					// A test run of its own: not a child reporting to this file's runner (`NODE_TEST_CONTEXT` left out).
					env: {
						...withoutRunner(process.env),
						CHROMIUM_BIN: join(import.meta.dirname, "process-chromium", "chromium.sh"),
						P4_REAL_CHROMIUM: process.env.CHROMIUM_BIN,
						P4_CHROMIUM_LAUNCHES: launches,
					},
					stdio: ["ignore", "pipe", "pipe"],
				},
			);
			let output = "";
			const keep = (chunk: Buffer) => {
				output += chunk;
			};
			run.stdout.on("data", keep);
			run.stderr.on("data", keep);
			const [code] = await once(run, "exit");
			assert.equal(code, 0, output);
			const lines = (await readFile(launches, "utf8")).trim().split("\n");
			assert.equal(lines.length, 2, "one Chromium, and one after it died");
			for (const line of lines) {
				const profile = /--user-data-dir=(\S+)/.exec(line)?.[1];
				assert.ok(profile !== undefined, line);
				await assert.rejects(stat(profile), { code: "ENOENT" }, `the profile ${profile} is removed`);
			}
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	});
});
