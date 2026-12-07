// The host bridge's page facet (`web.tsx`) across an apply of the plugin, in Chromium (only when asked:
// `P4_BROWSER_TESTS=1` with `CHROMIUM_BIN`), on p4's real server with a copy of the built-in plugins the test edits:
// the next code takes the values over, another version keeps the layout, a removal takes it off.

import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type Browser, DESKTOP } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import type { Values } from "../spec/schemas.ts";
import { VERSION } from "../spec/wire.ts";
import { AppPage, areas, change, expected, show } from "./app-page.ts";
import { ShellPage } from "./shell-page.ts";
import { BUILDS, type EditedPi, editedPi } from "./test-pi.ts";

describe("an apply of the plugin", { skip: BROWSER_SKIP }, () => {
	let pi: EditedPi;
	let browser: Browser;
	let app: AppPage;
	let shell: ShellPage;

	before(async () => {
		pi = await editedPi(context);
		browser = pi.browser;
		app = new AppPage(pi);
		shell = await ShellPage.start(pi, context);
	}, BUILDS);

	after(async () => {
		await shell?.close();
		await pi?.close(context);
	});

	/** Applies an edit of the page facet that only marks its code as the new one, `globalThis[name]`. */
	const applyMarked = (name: string) =>
		pi.edit(
			"host-bridge/web.tsx",
			(source) => `${source}\n(globalThis as { ${name}?: boolean }).${name} = true;\n`,
			context,
		);

	describe("in an app", () => {
		it("retires the stopped bridge's waiting answer", BUILDS, async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			// Hold the frame the bridge waits for after a show: a cancelled wait never runs it.
			await browser.evaluate(`(() => {
				const request = window.requestAnimationFrame, cancel = window.cancelAnimationFrame;
				window.requestAnimationFrame = (callback) => { window.__held = callback; return -427662; };
				window.cancelAnimationFrame = (id) => { if (id === -427662) window.__held = undefined; else cancel(id); };
				${show(areas(DESKTOP.width))};
				window.requestAnimationFrame = request;
			})()`);
			assert.equal(await browser.evaluate("typeof window.__held"), "function");
			await applyMarked("__stopApply");
			await browser.wait("window.__stopApply === true");
			await app.ready(2);
			await browser.evaluate("window.__held?.()");
			await app.frames(4);
			assert.deepEqual(
				(await app.readies()).map((at) => at.sequence),
				[1, 3],
			);
		});

		it("takes over the current values with one bridge", BUILDS, async () => {
			await app.open(areas(DESKTOP.width));
			await app.ready();
			const before = await app.listeners("pi-host");
			// The pointer resting in the area: the stopped bridge stops answering it.
			const at = { x: 600, y: 20 };
			await app.move(at);
			await app.answered("true");
			// A change while no code listens (it came during the apply): the app's current values answer the next
			// code's hello.
			const current: Values = {
				...areas(DESKTOP.width, 60),
				titlebarArea: { x: 90, y: 0, width: 1190, height: 60 },
			};
			await browser.evaluate(`window.__current = ${JSON.stringify(current)}`);
			await applyMarked("__applied");
			await browser.wait("window.__applied === true");
			// The new code says hello, and answers the app's hello with its number.
			await app.ready(2);
			assert.equal((await app.readies())[1]!.sequence, await browser.evaluate<number>("window.__sequence"));
			// The stopped code said bye, the new code hello at its start: the app learns the bridge's version of the
			// code now running, and asks it about the pointer.
			assert.deepEqual(
				(await app.sent()).filter((m) => m.kind === "hello" || m.kind === "bye").map((m) => m.kind),
				["hello", "bye", "hello"],
			);
			assert.deepEqual(await app.set(), expected(current));
			assert.equal(await app.listeners("pi-host"), before);
			// The new code's hello: the app gives it the resting pointer again (its own number); one bridge answers it,
			// once.
			const answersBefore = (await app.sent()).filter((m) => m.kind === "pointer").length;
			await app.place(`document.createElement("button")`, "left: 590px; top: 10px; width: 20px; height: 20px");
			await app.move(at);
			await app.answered("control !== null");
			await app.settled();
			assert.equal((await app.sent()).filter((m) => m.kind === "pointer").length - answersBefore, 1);
			const next = areas(DESKTOP.width, 52);
			await browser.evaluate(change(next));
			assert.deepEqual(await app.set(), expected(next));
			assert.deepEqual(pi.server.errors, []);
			assert.deepEqual(
				browser.console.filter((line) => line.includes("uncaught")),
				[],
			);
		});

		it(
			"that brings a bridge of another version keeps the layout as it is, says hello in its version and takes nothing of the app's",
			BUILDS,
			async () => {
				// The app covers a page whose hello is of another version; the layout stays until an app of the bridge's
				// version answers.
				await app.open(areas(DESKTOP.width));
				await app.ready();
				// The version every message says lives in `spec/wire.ts` (the constants apart from the schemas).
				const version = (from: number, to: number) =>
					pi.edit(
						"host-bridge/spec/wire.ts",
						(source) => source.replace(`export const VERSION = ${from};`, `export const VERSION = ${to};`),
						context,
					);
				await version(1, 2);
				await browser.wait(`window.__sent.at(-1)?.kind === "hello" && window.__sent.at(-1).version === 2`);
				await app.settled();
				assert.deepEqual(await app.set(), expected(areas(DESKTOP.width)));
				assert.equal(
					await browser.evaluate(`window.__sent.filter((m) => m.kind === "ready").length`),
					1,
					"nothing taken of this version's app",
				);
				// Back to this version: the page takes the app's values again.
				await version(2, 1);
				await app.ready(2);
				assert.deepEqual(await app.set(), expected(areas(DESKTOP.width)));
			},
		);
	});

	describe("framed", () => {
		beforeEach(() => shell.openShell());

		it(
			"an apply of the plugin says bye through the window, then hello; the next bridge learns the origin again",
			BUILDS,
			async () => {
				await browser.evaluate("__hello()");
				await shell.posted(`m.kind === "ready"`);
				await applyMarked("__applied");
				await browser.wait(
					`window.__got.filter(({ from, data }) => from === "frame" && data.message.kind === "hello").length === 2`,
				);
				// The shell answers the new bridge's hello only now: until then its transport sends only that hello.
				await browser.evaluate("__hello()");
				await shell.posted(`m.kind === "ready" && m.sequence === 2`);
				const recorded = await shell.order();
				assert.deepEqual(recorded.slice(recorded.indexOf("frame ready")), [
					"frame ready",
					"frame bye",
					"frame hello",
					"shell hello 2",
					"frame route",
					"frame ready",
				]);
				assert.ok((await shell.got()).every((entry) => entry.origin === pi.origin));
				assert.deepEqual(await shell.kinds("port"), []);
				assert.deepEqual(pi.server.errors, []);
			},
		);
	});
});

describe("a removal of the plugin", { skip: BROWSER_SKIP }, () => {
	let pi: EditedPi;
	let browser: Browser;
	let app: AppPage;

	// A Pi of its own: the plugin is gone afterwards.
	before(async () => {
		pi = await editedPi(context);
		browser = pi.browser;
		app = new AppPage(pi);
	}, BUILDS);

	after(async () => {
		await pi?.close(context);
	});

	it(
		"says bye after the bridge's last answer, and nothing after it, and takes the properties off",
		BUILDS,
		async () => {
			// Else the app keeps a removed bridge's last free answer for good, and the page's top bar stays laid out for
			// a window size gone since.
			await app.open(areas(DESKTOP.width));
			await app.ready();
			await app.move({ x: 420, y: 16 });
			await app.answered("control === null");
			await rm(join(pi.builtIn, "host-bridge"), { recursive: true });
			await until(pi.server.plugins, (state) => state.dirty.length > 0, within("the removal seen", context));
			await pi.server.apply(context);
			await browser.wait(`window.__sent.at(-1)?.kind === "bye"`);
			assert.equal(await app.listeners("pi-host"), 0);
			await app.place(`document.createElement("button")`, "left: 400px; top: 4px; width: 50px; height: 24px");
			await app.frames(5);
			assert.deepEqual((await app.sent()).at(-1), { kind: "bye", version: VERSION });
			assert.deepEqual(await app.set(), expected(undefined), "the removal takes the properties off");
		},
	);
});
