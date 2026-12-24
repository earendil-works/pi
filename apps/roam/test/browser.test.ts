// The browser driver (`src/api/v1/testing/browser.ts`) and a page test's start (`src/api/v1/testing/open-page.ts`), on the test page
// probe (`test/plugins/page-probe/`): `openPage` signs the page in (the page shows its root, not "Signed out"); size
// and colour scheme reach the page; a desktop has a mouse, a phone touch; a wheel turn scrolls at each corner; click
// and type are real input; Back, Forward and reload step through the history as the browser's buttons do; a screenshot
// is written; the page's errors are kept; the close ends browser and server. The process's Chromium (ERNDL-1587): two
// pages at once share no cookies or storage and both have focus; a closed page's context is gone and the next page
// works; one Chromium serves a process's pages, a new one starts once it died, and each one's profile is removed by the
// file's end, once no process runs on it (none killed, a process naming it waited for up to the close's grace, one
// naming another path never); one still starting then is cancelled (also one that exited or never answers on
// DevTools), and none starts after it (`test/process-chromium/`, run as a test file of its own).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	ids,
	type OpenedPage,
	openPage,
	PHONE,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";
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
	it("gives a desktop a hovering mouse and a phone a touch screen", async () => {
		for (const viewport of [DESKTOP, PHONE]) {
			const browser = await Browser.start();
			try {
				await browser.size(viewport);
				const query = viewport.phone ? "(hover: none) and (pointer: coarse)" : "(hover: hover) and (pointer: fine)";
				assert.equal(await browser.evaluate(`matchMedia("${query}").matches`), true, query);
			} finally {
				await browser.close();
			}
		}
	});

	it("opens a page signed in, at the viewport and colour scheme asked for", async () => {
		await probing({ viewport: PHONE, colorScheme: "dark" }, async ({ browser, open }) => {
			await open("/w/pi");
			await browser.wait(`document.querySelector("[data-probe-path]")?.textContent === "/w/pi"`);
			assert.equal(await browser.evaluate("document.querySelector('.pi-roam-signed-out') === null"), true);
			assert.equal(await browser.evaluate("innerWidth"), PHONE.width);
			assert.equal(await browser.evaluate("matchMedia('(pointer: coarse)').matches"), true, "touch emulated");
			assert.equal(await browser.evaluate("matchMedia('(prefers-color-scheme: dark)').matches"), true);
		});
	});

	// A window smaller than the emulated viewport drops the scrolling of input outside its real page area: a wheel turn
	// low on a desktop page did nothing.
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

/**
 * How `alone` runs a script: under its own `node --test` as the gates run a file (`test`: `--test-force-exit`) or to
 * its natural end (`test-unforced`: nothing may keep it alive), each case 60 s (its report comes before this case's
 * timeout); or as a plain script.
 */
type Runner = "test" | "test-unforced" | "plain";

/** The runner's flags. */
const RUNNER_FLAGS: Readonly<Record<Runner, readonly string[]>> = {
	test: ["--test", "--test-timeout=60000", "--test-force-exit"],
	"test-unforced": ["--test", "--test-timeout=60000"],
	plain: [],
};

/**
 * Runs `script` of `test/process-chromium/` in its own process as `runner` says, with a CHROMIUM_BIN recording each
 * launch in `launches`: `chromium.sh` (the real Chromium), or with `silent` `silent-chromium.sh`, which exits or lives
 * on without answering on DevTools. Killed when `signal` aborts (this case timed out). Its exit code and output.
 */
async function alone(
	script: string,
	runner: Runner,
	launches: string,
	signal: AbortSignal,
	silent?: "exits" | "stalls",
): Promise<{ readonly code: number | null; readonly output: string }> {
	const run = spawn(
		process.execPath,
		[
			"--conditions=source",
			"--disable-warning=ExperimentalWarning",
			...RUNNER_FLAGS[runner],
			`test/process-chromium/${script}`,
		],
		{
			// A run of its own: not a test file reporting to this file's runner.
			env: {
				...process.env,
				NODE_TEST_CONTEXT: undefined,
				CHROMIUM_BIN: join(
					import.meta.dirname,
					"process-chromium",
					silent === undefined ? "chromium.sh" : "silent-chromium.sh",
				),
				PI_ROAM_REAL_CHROMIUM: process.env.CHROMIUM_BIN,
				PI_ROAM_LAUNCH: silent,
				PI_ROAM_CHROMIUM_LAUNCHES: launches,
			},
			stdio: ["ignore", "pipe", "pipe"],
			signal,
		},
	);
	let output = "";
	const keep = (chunk: Buffer) => {
		output += chunk;
	};
	run.stdout.on("data", keep);
	run.stderr.on("data", keep);
	// The kill at `signal`'s abort comes as an `error` event (an AbortError): handled, so it is no unhandled event; the
	// exit that follows ends the wait below.
	run.on("error", () => {});
	const [code] = (await once(run, "exit")) as [number | null];
	return { code, output };
}

/** The profiles of the launches recorded in `launches`. */
async function profilesOf(launches: string): Promise<string[]> {
	const lines = (await readFile(launches, "utf8")).trim().split("\n");
	return lines.map((line) => /--user-data-dir=(\S+)/.exec(line)![1]!);
}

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

	it("gives two pages at once contexts of their own: no cookie or storage of the other's", async () => {
		await served(async (origin) => {
			const [a, b] = await Promise.all([Browser.start(), Browser.start()]);
			try {
				assert.notEqual(a.context, b.context);
				await Promise.all([a.open(`${origin}/`), b.open(`${origin}/`)]);
				await a.evaluate(
					`localStorage.setItem("who", "a"); sessionStorage.setItem("who", "a"); document.cookie = "who=a"`,
				);
				assert.deepEqual(
					await b.evaluate(`[localStorage.getItem("who"), sessionStorage.getItem("who"), document.cookie]`),
					[null, null, ""],
				);
			} finally {
				await a.close();
				await b.close();
			}
		});
	});

	it("keeps a page's focus with another tab of its context in front (focus emulated)", async () => {
		await served(async (origin) => {
			const page = await Browser.start();
			try {
				await page.open(`${origin}/`);
				// Without the emulation the page is a background tab now: no focus, hidden.
				await page.callBrowser("Target.createTarget", { url: "about:blank", browserContextId: page.context });
				await page.click("#field");
				assert.deepEqual(
					await page.evaluate("[document.hasFocus(), document.activeElement.id, document.visibilityState]"),
					[true, "field", "visible"],
				);
			} finally {
				await page.close();
			}
		});
	});

	it("disposes a closed page's context: no target can be made in it; the next page works", async () => {
		const a = await Browser.start();
		const context = a.context;
		await a.close();
		const b = await Browser.start();
		try {
			await assert.rejects(
				b.callBrowser("Target.createTarget", { url: "about:blank", browserContextId: context }),
				/Failed to find browser context/,
			);
			assert.equal(await b.evaluate("1 + 1"), 2);
		} finally {
			await b.close();
		}
	});

	/** A directory for a run's launches, removed after `fn`. */
	async function launching(fn: (launches: string) => Promise<void>): Promise<void> {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-process-chromium-"));
		try {
			await fn(join(dir, "launches"));
		} finally {
			await rm(dir, { recursive: true, force: true });
		}
	}

	it("is one per test process, started again once it died, each one's profile removed by the file's end", async (t) => {
		await launching(async (launches) => {
			const { code, output } = await alone("pages.ts", "test", launches, t.signal);
			assert.equal(code, 0, output);
			const profiles = await profilesOf(launches);
			assert.equal(profiles.length, 2, "one Chromium, and one after it died");
			for (const profile of profiles) {
				await assert.rejects(stat(profile), { code: "ENOENT" }, `the profile ${profile} is removed`);
			}
		});
	});

	it("removes a profile once no process runs on it, killing none found by it: a bystander waited for up to the close's grace, another profile's never", async (t) => {
		if (process.platform === "win32") return t.skip("no pgrep on Windows: a profile is removed without waiting");
		await launching(async (launches) => {
			const { code, output } = await alone("bystanders.ts", "plain", launches, t.signal);
			assert.equal(code, 0, output);
			const [, closed, exact, other] = /closed (\d+) exact (\w+) other (\w+)/.exec(output) ?? [];
			assert.equal(exact, "true", `a process naming the profile is not killed: ${output}`);
			assert.equal(other, "true", `nor one naming another path: ${output}`);
			assert.ok(Number(closed) >= 5_000, `waited for the one naming the profile up to the grace: ${output}`);
			assert.ok(Number(closed) < 10_000, `and no longer: ${output}`);
			// One pid: the process naming another profile's path is never among those waited for.
			assert.match(output, /Browser: processes \d+ still run on /, "reported, alone");
			const [profile] = await profilesOf(launches);
			await assert.rejects(stat(profile!), { code: "ENOENT" }, "the profile removed all the same");
		});
	});

	it("lets a plain script end once its last page closed: one Chromium per open page's span, its profile removed", async (t) => {
		await launching(async (launches) => {
			const { code, output } = await alone("plain.ts", "plain", launches, t.signal);
			assert.equal(code, 0, output);
			const profiles = await profilesOf(launches);
			assert.equal(profiles.length, 2, "each page's Chromium closed with it");
			for (const profile of profiles) await assert.rejects(stat(profile), { code: "ENOENT" });
		});
	});

	/**
	 * Runs `start-at-end.ts` (a page asked for just before the file's end): it ends by itself and passes, its one launch
	 * cancelled and its profile removed, a page asked for after the file's end refused. Its output.
	 */
	async function startAtEnd(runner: Runner, signal: AbortSignal, silent?: "exits" | "stalls"): Promise<string> {
		let ended = "";
		await launching(async (launches) => {
			const { code, output } = await alone("start-at-end.ts", runner, launches, signal, silent);
			assert.equal(code, 0, output);
			assert.match(output, /a page asked for after the file's end: refused/);
			const profiles = await profilesOf(launches);
			assert.equal(profiles.length, 1, "the Chromium asked for just before the file's end, none after it");
			await assert.rejects(stat(profiles[0]!), { code: "ENOENT" }, "its profile is removed");
			ended = output;
		});
		return ended;
	}

	it("cancels a Chromium still starting at the file's end and starts none after it: no profile left", async (t) => {
		const output = await startAtEnd("test", t.signal);
		assert.match(output, /just before the file's end: refused: Browser: the file's tests ended/);
	});

	// Astra, ERNDL-1587 follow-up: a start's poll for the port went on after its process exited (at the file's end, a
	// second timeout in the hook), and the file's end waited for a start whose process lived on without answering.
	it("fails a start at once whose Chromium exited before it answered on DevTools; its profile removed", async (t) => {
		await launching(async (launches) => {
			const { code, output } = await alone("exits.ts", "plain", launches, t.signal, "exits");
			assert.equal(code, 0, output);
			assert.match(output, /a start whose Chromium exited: failed/);
			const [profile] = await profilesOf(launches);
			await assert.rejects(stat(profile!), { code: "ENOENT" }, "its profile is removed");
		});
	});

	it("cancels a start whose Chromium never answers on DevTools: its process stopped, the file ends by itself", async (t) => {
		const output = await startAtEnd("test-unforced", t.signal, "stalls");
		assert.match(output, /just before the file's end: refused: Browser: the file's tests ended/);
	});

	// Opus, ERNDL-1587 follow-up: a wrapper that exited at once on SIGTERM left Chromium writing its profile again for up
	// to a second after the driver removed it (chromium-docker's shell, 2026-12-08).
	it("has a CHROMIUM_BIN that exits only once its Chromium did: nothing answers on its port after a SIGTERM", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-chromium-bin-"));
		const child = spawn(
			process.env.CHROMIUM_BIN!,
			["--headless=new", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "about:blank"],
			{ stdio: "ignore", signal: t.signal },
		);
		child.on("error", () => {});
		const exited = once(child, "exit");
		try {
			const port = await eventually(
				() => readFile(join(dir, "DevToolsActivePort"), "utf8").catch(() => ""),
				(text) => text.includes("\n"),
			);
			const version = `http://127.0.0.1:${port.split("\n")[0]}/json/version`;
			assert.equal((await fetch(version)).status, 200, "Chromium answers on its port");
			child.kill("SIGTERM");
			await exited;
			await assert.rejects(fetch(version), "its Chromium ended with it");
		} finally {
			child.kill("SIGKILL");
			await rm(dir, { recursive: true, force: true });
		}
	});

	it("ends the file's Chromium when it never answers the close: the stop's signals, the profile removed", async (t) => {
		await launching(async (launches) => {
			let frozen: number | undefined;
			try {
				const { code, output } = await alone("frozen.ts", "test", launches, t.signal);
				frozen = Number(/frozen (\d+)/.exec(output)?.[1]);
				assert.equal(code, 0, output);
				const [profile] = await profilesOf(launches);
				await assert.rejects(stat(profile!), { code: "ENOENT" }, "the profile is removed");
			} finally {
				// The frozen process is this test's to end: SIGKILL ends a stopped process.
				if (frozen !== undefined && !Number.isNaN(frozen)) {
					try {
						process.kill(frozen, "SIGKILL");
					} catch {
						// Gone already: the wrapper's watchdog ended it.
					}
				}
			}
		});
	});
});
