// The Terminals pane in the coding app's session frame (`terminals-pane.tsx`, `terminal-list.tsx`,
// `terminal-footer.tsx`, `terminal-switcher.tsx`, `terminal-view.tsx`, `terminal-session.ts`; the world
// `terminals-world.ts`): a pick from the "+" after Chat's tab opens it under the transcript (a step), empty at first,
// one New; New opens a shell in the session's folder and shows it live (a step); typed text reaches the program and its
// echo shows; a reload lands on the same terminal with its screen; a second terminal is a step, the list on the pane's
// edge shows both and switches (a step, also pressed with the transcript focused: Back returns to the transcript), and
// Back returns to the one before; Open terminal from the menu, the composer focused, gives the terminal's field the
// focus; the list's border drags it wider, kept over a reload. × kills a terminal, asking first while a job runs in it.
// A hidden terminal that prints or ends marks its row until the person looks. After a server restart a new page shows
// the same terminal and screen (an open page can't follow: the next server listens on another port); after an apply of
// the plugin the open pane reconnects on a new attach socket to them. An ended terminal keeps its screen, its footer
// says its exit code (and where it ran, the whole path as a tooltip), Start again here replaces it, × removes it. A
// machine's Settings list its terminals, a session's name opening it in the app drawing the page, and kill one (at a
// phone's width; the desktop's run in component tests, `machine-terminals-part.component.test.tsx`). On a 375 px phone a
// switcher at the top instead of the list, the key row above the footer, full touch targets: Ctrl from the row and "c"
// interrupt a job, the switcher's menu kills. The terminal's colours are the palette over the page's rendered text and
// canvas, light and dark, as the theme switches (an `ls` in colour). Two people at one terminal: a Viewer of the
// session watches its output in a smaller pane, panning over it (no row cut), typing nowhere, with no New and no Kill,
// and attaching changes nobody's size; a person alone at a terminal drives it without typing (their window's changes, a
// reload); of two who act, the one who typed last drives the size (their box), the other's page shows it scaled and
// offers Fit, which takes it back once: the Fit's box changes move nothing, the typist's next key takes it back, and a
// page whose socket reconnected takes nothing back from the person who typed since; the mouse merely moving over a page
// takes no size, a press does. Screenshots, dark and light, go to `SHOTS`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.
// roam-test: service worker (reconnecting a terminal after a restart or an update)

import assert from "node:assert/strict";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, type Browser, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { address, moved, settledArea } from "../../../test/coding-area.ts";
import { addView, at, historyMoves, PAINTED, pathTo } from "../../../test/page-tools.ts";
import { terminalPalette } from "../terminal-palette.ts";
import { colorNumber } from "../terminal-theme.ts";
import { keptOf } from "./kept-terminals.ts";
import {
	countAttachOpens,
	inScheme,
	noErrors,
	otherBrowser,
	PANE,
	pageShots,
	piece,
	screenShows,
	shots,
	showing,
	shownLive,
	terminalsWorld,
	transcriptLoaded,
	typeLine,
} from "./terminals-world.ts";

/** K, in DevTools' key description. */
const KEY_K = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75 };

/** Ctrl and Meta, in DevTools' modifier bits: `mod` off a Mac and on one. */
const CTRL = 2;
const META = 4;

describe("the Terminals pane on a desktop", { skip: BROWSER_SKIP }, () => {
	it("opens a terminal, echoes what is typed, and reload and Back land on the terminal shown", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			let seen = (await historyMoves(page)).length;
			await settledArea(page);
			await addView(page, PANE);
			await at(page, address(w.path, piece()));
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			seen = await moved(page, seen, ["pushState"], "the pick opens the pane");
			await transcriptLoaded(w);
			assert.deepEqual(
				await page.browser.evaluate(`(() => {
					const pane = document.querySelector("[data-terminals-pane]").getBoundingClientRect();
					const transcript = document.querySelector("[data-transcript]").getBoundingClientRect();
					return { below: pane.top >= transcript.bottom, across: pane.left < transcript.right && pane.right > transcript.left };
				})()`),
				{ below: true, across: true },
				"the pane under the transcript",
			);
			await page.browser.wait(`document.querySelector("[data-terminals-opens-at]") !== null`);
			assert.deepEqual(
				await page.browser.evaluate(`(() => {
					const empty = document.querySelector("[data-terminals-empty]").getBoundingClientRect();
					const room = document.querySelector("[data-terminals-empty]").parentElement.getBoundingClientRect();
					const list = document.querySelector("[data-terminals-list]");
					return {
						centred: Math.abs(empty.left - room.left - (room.right - empty.right)) <= 1 && Math.abs(empty.top - room.top - (room.bottom - empty.bottom)) <= 1,
						list: list?.querySelector("[data-terminals-none]")?.textContent,
						listNew: list?.querySelector("[data-terminals-new]") !== null,
						footer: document.querySelector("[data-terminals-opens-at]").textContent.startsWith("Opens on This device · "),
					};
				})()`),
				{ centred: true, list: "No terminals", listNew: true, footer: true },
				"with no terminal the empty state is centred where it would be, the list and footer stay",
			);
			await page.browser.click("[data-terminals-new]");
			const first = await shownLive(w);
			await at(page, address(w.path, piece(first)));
			seen = await moved(page, seen, ["pushState"], "a new terminal is a step");
			await typeLine(w, "pwd; echo p4-$((6*7))");
			await screenShows(w, "p4-42");
			await screenShows(w, w.dir);
			await shots(w, "terminals-pane-desktop");
			await page.open(address(w.path, piece(first)));
			await showing(w, first);
			await screenShows(w, "p4-42");
			seen = (await historyMoves(page)).length;
			await page.browser.click("[data-terminals-new]");
			const second = await shownLive(w, first);
			await at(page, address(w.path, piece(second)));
			seen = await moved(page, seen, ["pushState"], "a second terminal is a step");
			await page.browser.wait(
				`document.querySelectorAll("[data-terminals-list] [data-terminals-item]").length === 2`,
			);
			await page.browser.click(`[data-terminals-item="${first}"]`);
			await at(page, address(w.path, piece(first)));
			await showing(w, first);
			seen = await moved(page, seen, ["pushState"], "a switch is a step");
			await page.browser.back();
			await at(page, address(w.path, piece(second)));
			await showing(w, second);
			await page.browser.back();
			await at(page, address(w.path, piece(first)));
			await showing(w, first);
			// The list's border drags it wider, and the width is kept in this browser.
			const listWidth = `Math.round(document.querySelector("[data-terminals-list]").getBoundingClientRect().width)`;
			const before = await page.browser.evaluate<number>(listWidth);
			const splitter = await page.browser.box("[data-terminals-splitter]");
			await page.browser.drag("[data-terminals-splitter]", splitter.x - 80, splitter.y + splitter.height / 2);
			await page.browser.wait(`Math.abs(${listWidth} - ${before + 80}) <= 2`);
			await page.open(address(w.path, piece(first)));
			await showing(w, first);
			await page.browser.wait(`Math.abs(${listWidth} - ${before + 80}) <= 2`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Page audit: the splitter's value was measured only when the list rendered, so a pane resized under a list clamped
	// to half of it left the value stale. Round 2: its value is a share of the pane, its range the stylesheet's (it was
	// pixels against an implied maximum of 100).
	it("says the list's share of the pane on its splitter, in its range, also after the pane resized it", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			await settledArea(page);
			await addView(page, PANE);
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			await page.browser.click("[data-terminals-new]");
			await shownLive(w);
			const listWidth = `Math.round(document.querySelector("[data-terminals-list]").getBoundingClientRect().width)`;
			const share = `Math.round(document.querySelector("[data-terminals-list]").getBoundingClientRect().width / document.querySelector("[data-terminals-list]").parentElement.getBoundingClientRect().width * 100)`;
			const aria = (name: string) =>
				`Number(document.querySelector("[data-terminals-splitter]").getAttribute("aria-value${name}"))`;
			const valueNow = aria("now");
			await page.browser.wait(`${valueNow} === ${share} && ${aria("max")} === 50 && ${aria("min")} > 0`);
			// Dragged far wider than half the pane: the stylesheet clamps it there.
			const splitter = await page.browser.box("[data-terminals-splitter]");
			await page.browser.drag("[data-terminals-splitter]", splitter.x - 2000, splitter.y + splitter.height / 2);
			await page.browser.wait(`${valueNow} === 50`);
			const wide = await page.browser.evaluate<number>(listWidth);
			await page.browser.call("Emulation.setDeviceMetricsOverride", {
				width: 1000,
				height: 900,
				deviceScaleFactor: 1,
				mobile: false,
			});
			await page.browser.wait(`${listWidth} < ${wide}`);
			await page.browser.wait(`${valueNow} === ${share}`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// Astra, ERNDL-1770 review round 2: the list's row, unmarked, focused the pane in place before its step, so Back from
	// the terminal landed on the pane instead of the transcript.
	it("shows a terminal from its row as that step alone, also from the transcript focused", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const first = await shownLive(w);
			await at(page, address(w.path, piece(first)));
			await page.browser.click("[data-terminals-new]");
			const second = await shownLive(w, first);
			await at(page, address(w.path, piece(second)));
			await settledArea(page);
			await page.browser.click(`[data-pane-tab="transcript"] [role="tab"]`);
			await at(page, address(w.path));
			await settledArea(page);
			const seen = (await historyMoves(page)).length;
			await page.browser.click(`[data-terminals-item="${first}"]`);
			await at(page, address(w.path, piece(first)));
			await moved(page, seen, ["pushState"], "the row's step alone");
			await page.browser.back();
			await at(page, address(w.path));
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("gives the terminal's field the focus when Open terminal from the menu shows it, the composer focused before", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			await at(page, address(w.path, piece(terminal)));
			await settledArea(page);
			await page.browser.click(`[data-pane-tab="transcript"] [role="tab"]`);
			await at(page, address(w.path));
			await settledArea(page);
			await page.browser.click("[data-message]");
			await page.browser.wait(`document.activeElement?.closest("[data-message]") != null`);
			const mod = (await page.browser.evaluate<boolean>("/Mac|iPhone|iPad/.test(navigator.platform)")) ? META : CTRL;
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...KEY_K, modifiers: mod });
			await page.browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...KEY_K, modifiers: mod });
			const row = `[data-command-menu] [data-command-row="Open terminal"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(row)}) !== null`);
			await page.browser.click(row);
			await at(page, address(w.path, piece(terminal)));
			await page.browser.wait(`document.activeElement?.matches("[data-terminal-input]") === true`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	// A late composer took the terminal's focus between a click on its screen and typing: the command went to chat.
	it("keeps the terminal's focus when the composer arrives", async () => {
		const w = await terminalsWorld(DESKTOP);
		const gate = Promise.withResolvers<void>();
		try {
			const { page } = w;
			const { browser } = page;
			// The composer needs the session's worker, the terminal doesn't.
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const scripts = runtime.workerScripts;
			runtime.workerScripts = async (ctx) => {
				await gate.promise;
				return scripts(ctx);
			};
			await page.open(address(w.path, piece()));
			await browser.click("[data-terminals-new]");
			await shownLive(w);
			await browser.click("[data-terminal-screen]");
			const focused = `document.activeElement?.matches("[data-terminal-input]") === true`;
			await browser.wait(focused);
			assert.equal(await browser.evaluate(`document.querySelector("[data-composer]") === null`), true);
			gate.resolve();
			await browser.wait(`document.querySelector("[data-composer] [contenteditable]") !== null`);
			await browser.evaluate(PAINTED);
			assert.equal(await browser.evaluate(focused), true, "the terminal kept the focus");
			await browser.call("Input.insertText", { text: "echo terminal-$((6*7))" });
			await browser.enter();
			await screenShows(w, "terminal-42");
			noErrors(w);
		} finally {
			gate.resolve();
			await w.close();
		}
	});

	it("kills an idle terminal at once, and asks before killing one running a job", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const first = await shownLive(w);
			await page.browser.click("[data-terminals-new]");
			const second = await shownLive(w, first);
			await page.browser.click(`[data-terminals-kill="${second}"]`);
			await showing(w, first);
			await page.browser.wait(`document.querySelector('[data-terminals-item="${second}"]') === null`);
			await typeLine(w, "echo job-$((6*7)); sleep 100");
			await screenShows(w, "job-42");
			await page.browser.click(`[data-terminals-kill="${first}"]`);
			await page.browser.click(`[data-terminals-busy="${first}"] [data-things-confirm-go]`);
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the Terminals pane across a restart and an apply", { skip: BROWSER_SKIP }, () => {
	it("shows the same terminal and screen after a server restart, from a new page, and it still echoes", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			await w.open(address(w.path, piece()));
			await w.page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			await typeLine(w, "echo before-$((6*7))");
			await screenShows(w, "before-42");
			await w.restart();
			await w.open(address(w.path, piece(terminal)));
			await showing(w, terminal);
			await screenShows(w, "before-42");
			await typeLine(w, "echo after-$((6*7))");
			await screenShows(w, "after-42");
			noErrors(w);
		} finally {
			await w.close();
		}
		assert.deepEqual(await keptOf(w.path[0]!), [], "the program survives a restart but not test teardown");
	});

	it("reconnects the open pane to the same terminal and screen after an apply of the terminals plugin", async () => {
		const w = await terminalsWorld(DESKTOP, { copy: true });
		try {
			await w.open(address(w.path, piece()));
			await w.page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			await typeLine(w, "echo before-$((6*7))");
			await screenShows(w, "before-42");
			await countAttachOpens(w.page.browser);
			// Every facet reloads: the pane's title is a text of the plugin's catalog.
			await w.apply("messages.ts", (text) => text.replace('title: "Terminals"', 'title: "Shells"'));
			await w.page.browser.wait(
				`[...document.querySelectorAll("[data-pane-tab], [data-pane-solo]")].some((tab) => tab.textContent.includes("Shells"))`,
			);
			// The socket from before the apply is gone: the pane is live again on a new one, as the same terminal.
			await w.page.browser.wait("window.attachOpened >= 1");
			await showing(w, terminal);
			await screenShows(w, "before-42");
			await typeLine(w, "echo after-$((6*7))");
			await screenShows(w, "after-42");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("an ended terminal in the pane", { skip: BROWSER_SKIP }, () => {
	it("keeps its screen, says its exit code in the footer, starts again where it ran in its place, and × removes it", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await page.open(address(w.path));
			await settledArea(page);
			await addView(page, PANE);
			await page.browser.click("[data-terminals-new]");
			const first = await shownLive(w);
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w, first);
			await page.browser.wait(
				`document.querySelector('[data-terminals-footer="${terminal}"] [data-terminals-state]')?.textContent === "Running"`,
			);
			await typeLine(w, "echo bye-$((6*7)); exit 3");
			await page.browser.wait(
				`document.querySelector('[data-terminals-footer="${terminal}"] [data-terminals-exit]')?.textContent === "Exited with code 3"`,
			);
			await page.browser.wait(
				`document.querySelector('[data-terminal="${terminal}"][data-terminal-state="ended"]') !== null`,
			);
			await page.browser.wait(
				`document.querySelector('[data-terminals-item="${terminal}"][data-terminals-ended]') !== null`,
			);
			await screenShows(w, "bye-42");
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector('[data-terminals-footer="${terminal}"] [data-terminals-where]').title`,
				),
				`This device · ${w.dir}`,
				"the whole path as the place's tooltip",
			);
			await shots(w, "terminals-below");
			await page.browser.click("[data-terminals-again]");
			const again = await shownLive(w, terminal);
			await at(page, address(w.path, piece(again)));
			await page.browser.wait(`document.querySelector('[data-terminals-item="${terminal}"]') === null`);
			await page.browser.wait(
				`document.querySelectorAll("[data-terminals-list] [data-terminals-item]").length === 2`,
			);
			await typeLine(w, "pwd; exit 4");
			await page.browser.wait(
				`document.querySelector('[data-terminals-footer="${again}"] [data-terminals-exit]')?.textContent === "Exited with code 4"`,
			);
			await screenShows(w, w.dir);
			await page.browser.click(`[data-terminals-kill="${again}"]`);
			await showing(w, first);
			await page.browser.click(`[data-terminals-kill="${first}"]`);
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			await shots(w, "terminals-empty", "[data-terminals-opens-at]");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("a hidden terminal's activity", { skip: BROWSER_SKIP }, () => {
	it("marks a hidden terminal's row when it prints or ends, until the person looks at it", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const first = await shownLive(w);
			await typeLine(w, "sleep 5; echo late-$((6*7))");
			await page.browser.click("[data-terminals-new]");
			const second = await shownLive(w, first);
			await typeLine(w, "sleep 5; exit 7");
			await page.browser.click("[data-terminals-new]");
			const third = await shownLive(w, second);
			await page.browser.wait(
				`document.querySelector('[data-terminals-item="${first}"][data-terminals-unseen]') !== null && document.querySelector('[data-terminals-item="${second}"][data-terminals-unseen][data-terminals-ended]') !== null && document.querySelector('[data-terminals-item="${third}"][data-terminals-unseen]') === null`,
			);
			await shots(w, "terminals-list-unseen");
			await page.browser.click(`[data-terminals-item="${first}"]`);
			await showing(w, first);
			await screenShows(w, "late-42");
			await page.browser.wait(
				`document.querySelector('[data-terminals-item="${first}"][data-terminals-unseen]') === null`,
			);
			await page.browser.click(`[data-terminals-item="${second}"]`);
			await page.browser.wait(
				`document.querySelector('[data-terminals-footer="${second}"] [data-terminals-exit]') !== null`,
			);
			await page.browser.wait(`document.querySelector("[data-terminals-unseen]") === null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

/** The shown terminal's rows drawn now: its size's rows. */
const ROWS = `document.querySelector("[data-terminal-screen] > div").children.length`;

/** The scale the shown terminal is drawn at (1: its size fits the box). */
const SCALE = `Number(document.querySelector("[data-terminal-screen]").style.getPropertyValue("--term-scale") || 1)`;

/** Waits until `browser`'s pane shows terminal `terminal`, live. */
function liveIn(browser: Browser, terminal: string): Promise<void> {
	return browser.wait(
		`document.querySelector(${JSON.stringify(`[data-terminal="${terminal}"][data-terminal-state="connected"]`)}) !== null`,
	);
}

/** Types `text` and Enter into the terminal `browser` shows (as an input method inserts it). */
async function typeIn(browser: Browser, text: string): Promise<void> {
	await browser.click("[data-terminal-screen]");
	await browser.wait(`document.activeElement?.matches("[data-terminal-input]") === true`);
	await browser.call("Input.insertText", { text });
	await browser.enter();
}

/** A desktop smaller than the owner's: its pane holds fewer rows. */
const SMALL = { ...DESKTOP, width: 1000, height: 640 };

describe("two people at one terminal", { skip: BROWSER_SKIP }, () => {
	it("lets a Viewer watch it in a smaller pane, panning over it, with nothing to type into, and resizes nothing", async () => {
		const w = await terminalsWorld(DESKTOP);
		let mia: Browser | undefined;
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			// A mark at the last column of the owner's terminal: its row must not be cut at the Viewer's box.
			await typeLine(w, "printf '%*s\\n' $(($(stty size | cut -d' ' -f2)-1)) watch-$((6*7))");
			await screenShows(w, "watch-42");
			const rows = await page.browser.evaluate<number>(ROWS);
			mia = await otherBrowser(w, "Mia", "viewer", SMALL);
			await mia.open(`${page.origin}${address(w.path, piece(terminal))}`);
			await liveIn(mia, terminal);
			await mia.wait(`document.querySelector("[data-terminal-screen]")?.textContent.includes("watch-42") === true`);
			// Mia's pane is smaller: her screen pans over the terminal at its size, unscaled.
			await mia.wait(`document.querySelector("[data-terminal-screen]").parentElement.hasAttribute("data-pans")`);
			assert.equal(await mia.evaluate<number>(SCALE), 1, "a watcher's screen is not scaled");
			assert.deepEqual(
				await mia.evaluate(`(() => ({
					readOnly: document.querySelector("[data-terminal-input]")?.readOnly,
					offered: ["[data-terminals-new]", "[data-terminals-kill]", "[data-terminals-fit]"]
						.filter((selector) => document.querySelector(selector) !== null),
					footer: document.querySelector("[data-terminals-watching]")?.textContent,
					rows: ${ROWS},
				}))()`),
				{ readOnly: true, offered: [], footer: "Watching only", rows },
				"Mia watches the owner's terminal at its size, with nothing to act with",
			);
			assert.equal(
				await mia.evaluate<number>(
					`[...document.querySelector("[data-terminal-screen] > div").children].filter((row) => row.scrollWidth > row.clientWidth + 1).length`,
				),
				0,
				"no row cut",
			);
			assert.deepEqual(
				await page.browser.evaluate(
					`({ rows: ${ROWS}, fit: document.querySelector("[data-terminals-fit]") !== null })`,
				),
				{ rows, fit: false },
				"the owner's terminal keeps its size, and fits the owner's box",
			);
			assert.deepEqual([mia.errors, page.browser.errors, w.server().errors], [[], [], []]);
		} finally {
			await mia?.close();
			await w.close();
		}
	});

	it("takes the size of whoever typed last; the other page shows it scaled and offers Fit, which takes it back", async () => {
		const w = await terminalsWorld(DESKTOP);
		let ben: Browser | undefined;
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			const big = await page.browser.evaluate<number>(ROWS);
			ben = await otherBrowser(w, "Ben", "editor", SMALL);
			await ben.open(`${page.origin}${address(w.path, piece(terminal))}`);
			await liveIn(ben, terminal);
			// Attaching resizes nothing: Ben sees Anna's size, scaled, and Fit.
			await ben.wait(`${SCALE} < 1 && document.querySelector("[data-terminals-fit]") !== null`);
			assert.equal(await ben.evaluate<number>(ROWS), big);
			// Ben types: the terminal takes his box before his line runs (the shell reads his size); Anna's page shows it
			// smaller and offers Fit.
			await typeIn(ben, "echo ben-$(stty size)");
			await ben.wait(`${SCALE} === 1 && document.querySelector("[data-terminals-fit]") === null`);
			const small = await ben.evaluate<number>(ROWS);
			assert.ok(small < big, `Ben's box holds fewer rows (${small} < ${big})`);
			await page.browser.wait(`${ROWS} === ${small} && document.querySelector("[data-terminals-fit]") !== null`);
			await screenShows(w, `ben-${small} `);
			// Anna's Fit takes it back to her box.
			await page.browser.click("[data-terminals-fit]");
			await page.browser.wait(`${ROWS} === ${big} && document.querySelector("[data-terminals-fit]") === null`);
			await ben.wait(
				`${ROWS} === ${big} && ${SCALE} < 1 && document.querySelector("[data-terminals-fit]") !== null`,
			);
			assert.deepEqual([ben.errors, page.browser.errors, w.server().errors], [[], [], []]);
		} finally {
			await ben?.close();
			await w.close();
		}
	});
	it("takes no size from a person merely moving the mouse over it; a press makes them drive it", async () => {
		const w = await terminalsWorld(DESKTOP);
		let ben: Browser | undefined;
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			// The program asks for every move of the mouse (mode 1003); the shell's echo shows what reached it.
			await typeLine(w, "printf '\\033[?1003h'; sleep 60");
			const big = await page.browser.evaluate<number>(ROWS);
			ben = await otherBrowser(w, "Ben", "editor", SMALL);
			await ben.open(`${page.origin}${address(w.path, piece(terminal))}`);
			await liveIn(ben, terminal);
			await ben.wait(`${SCALE} < 1 && document.querySelector("[data-terminals-fit]") !== null`);
			const box = await ben.evaluate<{ x: number; y: number }>(
				`(() => { const r = document.querySelector("[data-terminal-screen]").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`,
			);
			for (const step of [0, 20, 40]) {
				await ben.call("Input.dispatchMouseEvent", { type: "mouseMoved", x: box.x + step, y: box.y + step });
			}
			// Nothing to wait for when nothing happens: a resize here takes milliseconds.
			await ben.evaluate("new Promise((done) => setTimeout(done, 500))");
			assert.equal(await page.browser.evaluate<number>(ROWS), big, "a move of Ben's mouse took the size");
			// A press is the person's: it reaches the program, and Ben drives from then on.
			await ben.call("Input.dispatchMouseEvent", {
				type: "mousePressed",
				x: box.x,
				y: box.y,
				button: "left",
				clickCount: 1,
			});
			await ben.call("Input.dispatchMouseEvent", {
				type: "mouseReleased",
				x: box.x,
				y: box.y,
				button: "left",
				clickCount: 1,
			});
			await page.browser.wait(`${ROWS} < ${big}`);
			assert.deepEqual([ben.errors, page.browser.errors, w.server().errors], [[], [], []]);
		} finally {
			await ben?.close();
			await w.close();
		}
	});

	it("follows the window of the one person at a terminal without their typing, also after a reload", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			const tall = await page.browser.evaluate<number>(ROWS);
			await page.browser.size({ ...DESKTOP, height: 760 });
			await page.browser.wait(`${ROWS} < ${tall} && document.querySelector("[data-terminals-fit]") === null`);
			await w.open(address(w.path, piece(terminal)));
			await showing(w, terminal);
			await page.browser.size(DESKTOP);
			await page.browser.wait(`${ROWS} === ${tall} && document.querySelector("[data-terminals-fit]") === null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("sizes the terminal once on Fit: the Fit's box changes don't move it, the typist's next key takes it back", async () => {
		const w = await terminalsWorld(DESKTOP);
		let ben: Browser | undefined;
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			const big = await page.browser.evaluate<number>(ROWS);
			ben = await otherBrowser(w, "Ben", "editor", SMALL);
			await ben.open(`${page.origin}${address(w.path, piece(terminal))}`);
			await liveIn(ben, terminal);
			await typeIn(ben, "echo ben-$((6*7))");
			// His Fit goes as he types, his box's size only once the resize answered: until then he still sees Anna's rows.
			await ben.wait(`${SCALE} === 1 && document.querySelector("[data-terminals-fit]") === null`);
			const small = await ben.evaluate<number>(ROWS);
			await page.browser.wait(`${ROWS} === ${small} && document.querySelector("[data-terminals-fit]") !== null`);
			await page.browser.click("[data-terminals-fit]");
			await ben.wait(`${ROWS} === ${big}`);
			// Anna's window shrinks: she doesn't drive, so the terminal keeps the size her Fit gave it.
			await page.browser.size({ ...DESKTOP, height: 760 });
			await page.browser.wait(`document.querySelector("[data-terminals-fit]") !== null`);
			assert.equal(await ben.evaluate<number>(ROWS), big, "Anna's box change resized nothing");
			// Ben types: his box again.
			await typeIn(ben, "echo again-$((6*7))");
			await ben.wait(`${ROWS} === ${small} && document.querySelector("[data-terminals-fit]") === null`);
			assert.deepEqual([ben.errors, page.browser.errors, w.server().errors], [[], [], []]);
		} finally {
			await ben?.close();
			await w.close();
		}
	});

	it("takes nothing back after its socket reconnects from the person who typed since", async () => {
		const w = await terminalsWorld(DESKTOP, { copy: true });
		let ben: Browser | undefined;
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			await typeLine(w, "echo anna-$((6*7))");
			await screenShows(w, "anna-42");
			ben = await otherBrowser(w, "Ben", "editor", SMALL);
			await ben.open(`${page.origin}${address(w.path, piece(terminal))}`);
			await liveIn(ben, terminal);
			// A server-only edit: the attach sockets close and the pages attach again, their views as they were.
			await countAttachOpens(page.browser);
			await countAttachOpens(ben);
			// The facet's own file: an export there stays in its build (one in a file it imports would be dropped).
			await w.apply("server.ts", (text) => `${text}\nexport const RELOADED = 1;\n`);
			await page.browser.wait("window.attachOpened >= 1");
			await showing(w, terminal);
			// Ben reconnects independently: his keys go nowhere until his new socket's snapshot is in.
			await ben.wait("window.attachOpened >= 1");
			await liveIn(ben, terminal);
			await typeIn(ben, "echo ben-$((6*7))");
			await ben.wait(`document.querySelector("[data-terminals-fit]") === null && ${SCALE} === 1`);
			const small = await ben.evaluate<number>(ROWS);
			await page.browser.wait(`${ROWS} === ${small}`);
			// Anna's window shrinks: Ben typed last, so the terminal keeps his size.
			await page.browser.size({ ...DESKTOP, height: 760 });
			await page.browser.wait(`document.querySelector("[data-terminals-fit]") !== null`);
			assert.equal(await ben.evaluate<number>(ROWS), small, "Anna's box change resized nothing");
			assert.deepEqual([ben.errors, page.browser.errors, w.server().errors], [[], [], []]);
		} finally {
			await ben?.close();
			await w.close();
		}
	});
});

describe("a machine's terminals in its Settings", { skip: BROWSER_SKIP }, () => {
	// The desktop's run, in component tests: `machine-terminals-part.component.test.tsx`.
	it("lists the session's terminal with its session, and kills it after asking (phone)", async () => {
		const w = await terminalsWorld({ ...PHONE, width: 375 });
		try {
			const { page } = w;
			await w.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			await typeLine(w, "echo kept-$((6*7))");
			await screenShows(w, "kept-42");
			await w.open(pathTo([w.path[0]!], `/t/${w.device}/settings?app=pi.coding.app`));
			const row = `[data-terminals-kept-group="session"] [data-terminals-kept]`;
			// The row arrives before useTargetNames can name its session and draw the link.
			const session = `${row} [data-terminals-kept-session="${w.session}"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(session)}) !== null`);
			assert.equal(
				await page.browser.evaluate(`document.querySelector(${JSON.stringify(session)}).textContent`),
				"Deploy fix",
			);
			await pageShots(w, "terminals-machine-settings-phone", row);
			// The session's name opens it in the app drawing the page, its path looked up at the click.
			const settings = await page.browser.evaluate<string>("location.pathname + location.search");
			await page.browser.click(session);
			await at(page, pathTo(w.path, "?app=pi.coding.app"));
			await page.browser.back();
			await at(page, settings);
			await page.browser.wait(`document.querySelector(${JSON.stringify(row)}) !== null`);
			const kept = await page.browser.evaluate<string>(
				`document.querySelector(${JSON.stringify(row)}).dataset.terminalsKept`,
			);
			await page.browser.click(`[data-terminals-kept-kill="${kept}"]`);
			await page.browser.click(`[data-terminals-kept-confirm="${kept}"] [data-things-confirm-go]`);
			await page.browser.wait(`document.querySelector("[data-terminals-kept-none]") !== null`);
			await w.open(address(w.path, piece(terminal)));
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the terminal's colours", { skip: BROWSER_SKIP }, () => {
	it("are the palette over the page's rendered text and canvas, in light and in dark, as the theme switches", async () => {
		const w = await terminalsWorld(DESKTOP);
		try {
			const { page } = w;
			await mkdir(join(w.dir, "src"));
			await writeFile(join(w.dir, "run.sh"), "#!/bin/sh\n", { mode: 0o755 });
			await symlink("run.sh", join(w.dir, "link"));
			await page.open(address(w.path, piece()));
			await page.browser.click("[data-terminals-new]");
			await shownLive(w);
			// macOS's ls colours with -G, GNU's with --color: a folder in ANSI blue, a link magenta, a program red.
			await typeLine(w, `ls ${process.platform === "darwin" ? "-G" : "--color=always"}`);
			await screenShows(w, "run.sh");
			await transcriptLoaded(w);
			for (const scheme of ["dark", "light"] as const) {
				await inScheme(w, scheme);
				// The page's colours as Chrome computes them where the screen is drawn: Elanor's `oklch(…)`.
				const rendered = await page.browser.evaluate<{
					readonly foreground: string;
					readonly background: string;
				}>(`(() => {
					const at = document.querySelector("[data-terminal-screen]");
					const read = (property) => {
						const probe = document.createElement("span");
						probe.style.color = "var(" + property + ")";
						at.append(probe);
						const color = getComputedStyle(probe).color;
						probe.remove();
						return color;
					};
					return { foreground: read("--semantic-color-text-primary"), background: read("--semantic-color-background-canvas") };
				})()`);
				const palette = terminalPalette({
					foreground: colorNumber(rendered.foreground),
					background: colorNumber(rendered.background),
				});
				assert.equal(palette.scheme, scheme, `the page's ${scheme} colours make a ${scheme} terminal`);
				const hex = (color: number) => `#${color.toString(16).padStart(6, "0")}`;
				await page.browser.wait(
					`document.querySelector("[data-terminal-screen]").parentElement.style.getPropertyValue("--term-bg") === ${JSON.stringify(hex(palette.background))}`,
				);
				// The folder's name in the palette's blue (ANSI 4), as libghostty resolves it from the colours set.
				const blue = palette.ansi[4]!;
				await page.browser.wait(`[...document.querySelectorAll("[data-terminal-screen] span")].some((span) =>
					span.textContent === "src" && span.style.color === ${JSON.stringify(`rgb(${blue >> 16}, ${(blue >> 8) & 0xff}, ${blue & 0xff})`)})`);
				await page.browser.screenshot(join(SHOTS, `terminals-ls-${scheme}.png`));
			}
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("the Terminals pane on a phone", { skip: BROWSER_SKIP }, () => {
	it("opens a terminal in the strip, its key row fits a 375 px phone, and its Ctrl with c interrupts a job", async () => {
		const w = await terminalsWorld({ ...PHONE, width: 375 });
		try {
			const { page } = w;
			await page.open(address(w.path));
			await settledArea(page);
			await addView(page, PANE);
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			await shots(w, "terminals-empty-phone", "[data-terminals-empty]");
			await page.browser.click("[data-terminals-new]");
			const terminal = await shownLive(w);
			await at(page, address(w.path, piece(terminal)));
			await page.browser.wait(`document.querySelector("[data-terminal-keys]") !== null`);
			assert.deepEqual(
				await page.browser.evaluate(`(() => {
					const row = document.querySelector("[data-terminal-keys]");
					const keys = [...row.querySelectorAll("button")].map((key) => key.getBoundingClientRect());
					const full = parseFloat(getComputedStyle(document.documentElement).fontSize) * 3;
					return {
						scrolls: row.scrollWidth > row.clientWidth || document.documentElement.scrollWidth > innerWidth,
						outside: keys.filter((box) => box.left < 0 || box.right > innerWidth).length,
						small: keys.filter((box) => box.width < full || box.height < full).length,
					};
				})()`),
				{ scrolls: false, outside: 0, small: 0 },
				"every key in sight and a full touch target, nothing scrolling sideways",
			);
			assert.deepEqual(
				await page.browser.evaluate(`(() => {
					const full = parseFloat(getComputedStyle(document.documentElement).fontSize) * 3;
					const switcher = document.querySelector("[data-terminals-switcher]").getBoundingClientRect();
					const keys = document.querySelector("[data-terminal-keys]").getBoundingClientRect();
					const footer = document.querySelector("[data-terminals-footer]").getBoundingClientRect();
					return { switcher: switcher.height >= full, list: document.querySelector("[data-terminals-list]") === null, keysAboveFooter: keys.bottom <= footer.top };
				})()`),
				{ switcher: true, list: true, keysAboveFooter: true },
				"the switcher a full touch target at the top, no list, the key row above the footer",
			);
			// The terminal opened at the pane's size, before the key row took its share: alone at it, the page drives it to
			// the view's box, and the footer offers no Fit.
			await page.browser.wait(`document.querySelector("[data-terminals-fit]") === null`);
			await typeLine(w, "sleep 100");
			await page.browser.settled(`[data-terminal-key="ctrl"]`);
			await page.browser.click(`[data-terminal-key="ctrl"]`);
			await page.browser.call("Input.insertText", { text: "c" });
			await typeLine(w, "echo p4-$((6*7))");
			await screenShows(w, "p4-42");
			await shots(w, "terminals-pane-phone");
			await page.browser.click("[data-terminals-switcher]");
			await page.browser.wait(`document.querySelector("[data-terminals-menu] [data-terminals-item]") !== null`);
			await shots(w, "terminals-switcher-open-phone", "[data-terminals-menu]");
			await page.browser.escape();
			await page.browser.wait(`document.querySelector("[data-terminals-menu]") === null`);
			await typeLine(w, "exit 2");
			await page.browser.wait(
				`document.querySelector('[data-terminals-footer="${terminal}"] [data-terminals-exit]')?.textContent === "Exited with code 2"`,
			);
			await shots(w, "terminals-ended-phone");
			await page.browser.click("[data-terminals-switcher]");
			await page.browser.click(`[data-terminals-menu] [data-terminals-kill="${terminal}"]`);
			await page.browser.wait(`document.querySelector("[data-terminals-empty]") !== null`);
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
