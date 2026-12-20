// The title bar under the Radius shell's stand-in: one bar, the same as everywhere, laid out around the controls the
// shell draws over it (its machine switcher and its logo, the `regions` it gives). On a phone the bar takes the shell's
// whole row (the titlebar area): the sidebar's toggle first, Inbox an item of its own past the switcher, the account
// before the logo, and no control of the page under one of the shell's; no menu of the shell's own (☰). In a narrow
// row what doesn't fit folds into ⋯, the toggle and the account staying, also at double text size. The statuses, while
// offline, keep clear of the shell's controls too, on a phone and on a desktop. Each case opens a fresh document on one
// Pi; the last case stops the server to disconnect the page.

import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { pathTo } from "../../../test/page-tools.ts";
import { pluginFile } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import type { Values } from "../spec/schemas.ts";
import { SETTLED } from "./app-page.ts";
import { ShellPage } from "./shell-page.ts";
import { BUILDS, type TestPi, testPi } from "./test-pi.ts";

/** The shell's phone row below an 8px safe area, `width` wide: its switcher after the toggle's room, its logo last. */
function phone(width: number): Values {
	return {
		insets: { top: 56, right: 0, bottom: 20, left: 0 },
		titlebarArea: { x: 0, y: 8, width, height: 48 },
		regions: [
			{ id: "pi-phone-switcher", x: 64, y: 18, width: 108, height: 28 },
			{ id: "radius-link", x: width - 40, y: 16, width: 32, height: 32 },
		],
	};
}

/** The shell's 44px desktop bar with all its controls on the left. */
const DESKTOP: Values = {
	insets: { top: 44, right: 0, bottom: 0, left: 0 },
	titlebarArea: { x: 240, y: 0, width: 528, height: 44 },
	regions: [
		{ id: "radius-home", x: 8, y: 6, width: 32, height: 32 },
		{ id: "pi-switcher", x: 48, y: 8, width: 152, height: 28 },
		{ id: "home", x: 200, y: 6, width: 32, height: 32 },
	],
};

const BAR = "[data-title-bar]";
const TOGGLE = `${BAR} [data-coding-rail-toggle]`;
const INBOX = `${BAR} [data-coding-inbox-entry]`;
const ACCOUNT = `${BAR} [data-account]`;
const MORE = `${BAR} [data-title-bar-more]`;
const element = (selector: string) => `document.querySelector(${JSON.stringify(selector)})`;

/** A box in the frame's viewport. */
type Box = { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number };

/** A page expression: the boxes of the bar's controls that show, with a name for each. */
const CONTROLS = `[...document.querySelectorAll('${BAR} :is(button, a)')]
	.filter((e) => e.checkVisibility())
	.map((e) => ({ name: (e.getAttribute("aria-label") ?? e.textContent).slice(0, 12), ...e.getBoundingClientRect().toJSON() }))`;

/** The names of `controls` that overlap one of `values`' regions. */
function underShell(controls: readonly (Box & { name: string })[], values: Values): string[] {
	return controls
		.filter((box) =>
			values.regions.some(
				(region) =>
					region.x < box.right &&
					region.x + region.width > box.left &&
					region.y < box.bottom &&
					region.y + region.height > box.top,
			),
		)
		.map((box) => box.name);
}

describe("the title bar under the shell's controls", { skip: BROWSER_SKIP }, () => {
	let pi: TestPi;
	let shell: ShellPage;
	let workspace: WorkspaceId;
	let start: string;

	before(async () => {
		pi = await testPi(context, [], ["test/plugins/bar-hold"]);
		// Size the frame before loading the page. A resize at the first hello races its initial render.
		shell = await ShellPage.start(pi, context, 390);
		workspace = (await thingsStore(pi.server.host, context)).pi;
		start = pathTo([workspace], "?app=pi.coding.app");
	}, BUILDS);

	after(async () => {
		await shell?.close();
		await pi?.close(context);
	});

	// Keep the expression and the frame's address in the runner's wait report, not just "false did not pass".
	const wait = (expression: string) =>
		eventually(async () => {
			const result = await shell.inFrame<string>(
				`Boolean(${expression}) ? "" : location.pathname + location.search`,
			);
			assert.ok(result === "", `waiting for ${expression} at ${result}`);
		});
	const rect = (selector: string) => shell.inFrame<Box>(`${element(selector)}.getBoundingClientRect().toJSON()`);
	const controls = () => shell.inFrame<(Box & { name: string })[]>(CONTROLS);

	async function open(path: string, area: Values) {
		await shell.openShell(path);
		await pi.browser.evaluate(`__hello(location.origin + "/pi/org/server", ${JSON.stringify(area)})`);
		await shell.posted('m.kind === "ready"');
	}

	async function values(layout: Values) {
		await pi.browser.evaluate(
			`__post({ kind: "values", version: 1, sequence: __next(), values: { ...${JSON.stringify(layout)}, linkBase: location.origin + "/pi/org/server" } })`,
		);
		await wait(
			`document.documentElement.style.getPropertyValue("--titlebar-area-width") === "${layout.titlebarArea.width}px"`,
		);
	}

	it("lays the bar out around the shell's controls: the toggle first, Inbox past the switcher, the account before the logo (phone)", async () => {
		const layout = phone(390);
		await open(start, layout);
		await wait(`${element(TOGGLE)} && ${element(INBOX)} && ${element(ACCOUNT)}`);
		await shell.inFrame(SETTLED);
		const [switcher, logo] = layout.regions;
		assert.ok(switcher !== undefined && logo !== undefined);
		const toggle = await rect(TOGGLE);
		const inbox = await rect(INBOX);
		const account = await rect(ACCOUNT);
		const boxes = JSON.stringify({ toggle, inbox, account, controls: await controls() });
		assert.ok((await controls())[0]?.name.startsWith("Show sidebar"), `the toggle first: ${boxes}`);
		assert.ok(toggle.right <= switcher.x, `the toggle before the switcher: ${boxes}`);
		assert.ok(inbox.left >= switcher.x + switcher.width, `Inbox past the switcher: ${boxes}`);
		assert.ok(account.right <= logo.x, `the account before the logo: ${boxes}`);
		assert.deepEqual(underShell(await controls(), layout), [], boxes);
		assert.equal(await shell.inFrame(`${element("[data-phone-menu]")} === null`), true, "no menu of the shell's");
		assert.deepEqual(pi.browser.errors, []);
	});

	it("folds into ⋯ in a narrow row, the toggle and the account staying, none under the shell's controls (phone)", async () => {
		await open(start, phone(390));
		await wait(`${element(TOGGLE)} && ${element(ACCOUNT)}`);
		for (const width of [360, 320]) {
			const layout = phone(width);
			await pi.browser.evaluate(`frame.style.width = "${width}px"`);
			await values(layout);
			for (const size of ["", "200%"]) {
				await shell.inFrame(`document.documentElement.style.fontSize = "${size}"`);
				await wait(`innerWidth === ${width} && ${element(MORE)}?.checkVisibility()`);
				await shell.inFrame(SETTLED);
				const shown = await controls();
				const trace = JSON.stringify({ width, size, shown });
				assert.ok(
					shown.some((box) => box.name.startsWith("Show sidebar")),
					`the toggle stays: ${trace}`,
				);
				assert.ok(
					await shell.inFrame<boolean>(`${element(ACCOUNT)}.checkVisibility()`),
					`the account stays: ${trace}`,
				);
				assert.deepEqual(underShell(shown, layout), [], trace);
			}
		}
		await shell.inFrame(`document.documentElement.style.fontSize = ""`);
		await pi.browser.evaluate(`frame.style.width = "390px"`);
		assert.deepEqual(pi.browser.errors, []);
	});

	describe("with a pending plugin change", () => {
		before(async () => {
			await appendFile(await pluginFile(pi.server.userRoot, "framer", "server.ts"), "\n// Changed\n");
		});

		it("keeps the statuses clear of the shell's controls while offline, on a phone and a desktop", async () => {
			const { server, browser } = pi;
			await until(
				pi.server.plugins,
				({ dirty }) => dirty.includes("framer"),
				within("framer marked changed", context),
			);
			const layout = phone(390);
			await open(start, layout);
			await wait(`${element('[data-plugins-chip="changed"]')} && ${element(ACCOUNT)}`);
			await server.stop(context);
			await wait(`${element("[data-connection]")} && ${element("[data-plugins-chip]")}`);
			for (const size of ["", "200%"]) {
				await shell.inFrame(`document.documentElement.style.fontSize = "${size}"`);
				await shell.inFrame(SETTLED);
				const shown = await controls();
				const connection = await rect("[data-connection]");
				const trace = JSON.stringify({ size, connection, shown });
				assert.deepEqual(underShell([{ name: "connection", ...connection }, ...shown], layout), [], trace);
			}
			// The narrowest desktop, the shell's controls all on the left beside the titlebar area.
			await shell.inFrame(`document.documentElement.style.fontSize = ""`);
			await browser.evaluate(`frame.style.width = "768px"`);
			await values(DESKTOP);
			await wait(`${element(ACCOUNT)} && ${element(BAR)}.clientHeight <= 44`);
			for (const size of ["", "200%"]) {
				await shell.inFrame(`document.documentElement.style.fontSize = "${size}"`);
				await shell.inFrame(SETTLED);
				const shown = await controls();
				const connection = await rect("[data-connection]");
				const trace = JSON.stringify({ size, connection, shown });
				assert.equal((await rect(BAR)).bottom, DESKTOP.insets.top, trace);
				assert.deepEqual(underShell([{ name: "connection", ...connection }, ...shown], DESKTOP), [], trace);
				for (const box of shown) assert.ok(box.right <= 768 && box.left >= DESKTOP.titlebarArea.x, trace);
			}
		});
	});
});
