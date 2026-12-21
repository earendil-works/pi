// The board view in a browser (skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`): at both widths and in both
// themes, a board with the agent's boxes, an arrow and a text drawn under the bar, the person listed as here (their
// view's `look` reached the server) and staying listed, never blinking, while they draw; a pen stroke drawn adds one
// item and leaves the camera where it was; a press with the text tool opens a field that keeps the focus, its words
// added; the wheel
// with Ctrl (a trackpad's pinch) zooms the board and not the page. Shots in `SHOTS` (`canvas-board-<look>`, `canvas-drawn-<look>`).

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import type { Look } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { type BoardId, BoardKind, BoardView } from "../contract.ts";
import { newItemOf } from "../drawn.ts";

describe("the board view, in a browser", { skip: BROWSER_SKIP }, () => {
	for (const look of [
		{ viewport: DESKTOP, colorScheme: "light" },
		{ viewport: DESKTOP, colorScheme: "dark" },
		{ viewport: PHONE, colorScheme: "light" },
	] satisfies Look[]) {
		const at = `${look.viewport.phone ? "phone" : "desktop"}-${look.colorScheme}`;
		it(`draws the board, adds a pen stroke in place, zooms the board alone (${at})`, async () => {
			const w = await hooksWorld(look);
			try {
				await drawn(w, at, look.viewport.phone === true);
			} finally {
				await closeChecked(w);
			}
		});
	}
});

/** A board in Team with two boxes, an arrow between them and a text, as the agent draws them. */
async function boardIn(w: HooksWorld): Promise<BoardId> {
	return w.page.server.host.root(async (ctx) => {
		const { thing } = await makeThing(
			await ctx.get(Things, {}),
			BoardKind,
			{ name: "Plan", workspace: w.team, input: {}, by: BY },
			ctx,
		);
		const board = await ctx.get(BoardKind.contract, { workspace: w.team, thing });
		const items = [
			newItemOf({ kind: "rect", x: 0, y: 0, w: 160, h: 80, color: "blue", fill: "tint" }),
			newItemOf({ kind: "text", x: 40, y: 26, text: "Client" }),
			newItemOf({ kind: "ellipse", x: 320, y: 140, w: 160, h: 90, color: "green", fill: "tint" }),
			newItemOf({ kind: "text", x: 372, y: 170, text: "API" }),
			newItemOf({ kind: "line", x1: 164, y1: 40, x2: 316, y2: 185, arrow: "end" }),
			newItemOf({ kind: "text", x: 0, y: 260, text: "Ship by Friday", color: "violet" }),
		];
		await board.add!({ items }, ctx);
		return thing;
	}, context);
}

/** A press at `from`, a drag in steps to `to` and a release, as the person's mouse. */
async function mouse(w: HooksWorld, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
	const send = (params: object) => w.page.browser.call("Input.dispatchMouseEvent", params);
	await send({ type: "mouseMoved", ...from });
	await send({ type: "mousePressed", ...from, button: "left", buttons: 1, clickCount: 1 });
	for (let step = 1; step <= 8; step++) {
		const at = { x: from.x + ((to.x - from.x) * step) / 8, y: from.y + ((to.y - from.y) * step) / 8 };
		await send({ type: "mouseMoved", ...at, button: "left", buttons: 1 });
	}
	await send({ type: "mouseReleased", ...to, button: "left", buttons: 0, clickCount: 1 });
}

/** The case, on world `w`, its shots named `at`. */
async function drawn(w: HooksWorld, at: string, phone: boolean): Promise<void> {
	const board = await boardIn(w);
	await w.probe("view", { w: w.team, t: board, part: BoardView });
	// The probe draws the view with no pane around it: its host is made one, as tall as the window.
	await w.page.browser.evaluate(`(() => {
		const host = document.querySelector("[data-host]");
		host.style.height = "100vh";
		host.style.display = "flex";
		host.style.flexDirection = "column";
	})()`);
	await w.shows("[data-item]:nth-child(6)");
	await w.shows("[data-canvas-who] li");
	await w.page.browser.screenshot(join(SHOTS, `canvas-board-${at}.png`));
	const bar = await w.page.browser.box("[data-canvas-bar]");
	const surface = await w.page.browser.box("[data-canvas-surface]");
	assert.ok(bar.y + bar.height <= surface.y + 1, "the bar above the board");
	await w.shows("[data-canvas-who] li");
	assert.match(await w.page.browser.text("[data-canvas-who]"), /\(you\)/, "the person listed as here");
	if (phone) return;
	// Who is here holds still from now on: a view's calls render it again, and a view that left and came back on each
	// render made its chip blink.
	await w.page.browser.evaluate(`(() => {
		window.__blinks = 0;
		new MutationObserver((changes) => {
			for (const change of changes) window.__blinks += change.removedNodes.length;
		}).observe(document.querySelector("[data-canvas-who]"), { childList: true });
	})()`);
	// A pen stroke: added, and the board doesn't move under it.
	const camera = `document.querySelector("[data-canvas-surface] > g").getAttribute("transform")`;
	const before = await w.value<string>(camera);
	const from = { x: surface.x + surface.width * 0.3, y: surface.y + surface.height * 0.75 };
	await mouse(w, from, { x: from.x + 160, y: from.y - 40 });
	await w.shows("[data-item]:nth-child(7)");
	assert.equal(await w.value<string>(camera), before, "the camera stays where it was");
	assert.equal(await w.value<number>("window.__blinks"), 0, "who is here never blinked");
	await w.page.browser.screenshot(join(SHOTS, `canvas-drawn-${at}.png`));
	// A text: the tool picked, a press on the board opens a field that keeps the focus, the words typed are added.
	await w.page.browser.click('button[data-tool="text"]');
	const spot = { x: surface.x + surface.width * 0.7, y: surface.y + surface.height * 0.3 };
	for (const type of ["mousePressed", "mouseReleased"]) {
		await w.page.browser.call("Input.dispatchMouseEvent", {
			type,
			...spot,
			button: "left",
			buttons: 1,
			clickCount: 1,
		});
	}
	await w.shows("[data-canvas-text-editor]:focus");
	await w.page.browser.call("Input.insertText", { text: "Kickoff" });
	await w.page.browser.escape();
	await w.page.browser.wait(`[...document.querySelectorAll("[data-item]")].some((e) => e.textContent === "Kickoff")`);
	// A text's lines are never cut at its box: its frame draws what overflows.
	assert.equal(
		await w.value<string>(
			`getComputedStyle([...document.querySelectorAll("foreignObject[data-item]")].find((e) => e.textContent === "Kickoff")).overflow`,
		),
		"visible",
	);
	// Undo takes back the person's own work, the newest first, down to the board as the agent left it.
	const count = `document.querySelectorAll("[data-canvas-surface] [data-item]").length`;
	const drawnNow = await w.value<number>(count);
	await w.page.browser.click('button[data-tool="pen"]');
	for (const dy of [0, 30])
		await mouse(w, { x: from.x, y: from.y + 60 + dy }, { x: from.x + 120, y: from.y + 60 + dy });
	await w.page.browser.wait(`${count} === ${drawnNow + 2}`);
	for (let left = drawnNow + 1; left >= 6; left--) {
		await w.page.browser.wait(`!document.querySelector("[data-canvas-undo]").disabled`);
		await w.page.browser.click("[data-canvas-undo]");
		await w.page.browser.wait(`${count} === ${left}`);
	}
	await w.page.browser.wait(`document.querySelector("[data-canvas-undo]").disabled`);
	// The wheel with Ctrl zooms the board; the page keeps its scale.
	await w.page.browser.call("Input.dispatchMouseEvent", {
		type: "mouseWheel",
		x: from.x,
		y: from.y,
		deltaX: 0,
		deltaY: -100,
		modifiers: 2,
	});
	await w.page.browser.wait(
		`document.querySelector("[data-canvas-surface] > g").getAttribute("transform") !== ${JSON.stringify(before)}`,
	);
	assert.equal(await w.value<number>("window.visualViewport.scale"), 1, "the page doesn't zoom");
}
