// The main area's position over an apply of the chrome (`entry-scroll.ts`): the frame the apply mounts puts the main
// area where the frame it replaced left it, also for content wrapping with the width in a window narrower than the
// page's least width. Apart from `entry-scroll.test.ts`: the apply builds the chrome in a copy of the built-in plugins
// (`BUILDS`). Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, sep } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import {
	BROWSER_SKIP,
	type Browser,
	DESKTOP,
	openPage,
	owner,
	thingsStore,
	type Viewport,
} from "@earendil-works/p4/v1/testing";
import { pathTo } from "./chrome-page.ts";
import { MAIN, PLUGINS } from "./tall-page.ts";

/** Ctrl in a DevTools key event's modifiers: the text size's shortcut off a Mac. */
const CTRL = 2;

/** An apply builds the copy's chrome: about 5 s alone, 50 s in a mutation run's copy, over 120 s there under load. */
const BUILDS = { timeout: 600_000 };

describe("the main area's position over an apply of the chrome", { skip: BROWSER_SKIP }, () => {
	// Astra, review round 3: the frame an apply of the chrome mounted read the positions before the old one took its
	// own.
	it("keeps the main area's position over an apply of the chrome", BUILDS, async () => {
		await overApply(DESKTOP, async (browser) => {
			await browser.evaluate(`void (${MAIN}.scrollTop = 950)`);
			return 950;
		});
	});

	// Astra, review round 23: the frame gone, the document took the base's least width again before the old position was
	// taken, and the content rewrapped around it.
	it(
		"keeps the position of wrapping content over an apply in a window narrower than the page's least width",
		BUILDS,
		async () => {
			await overApply({ width: 300, height: 480, phone: false }, async (browser) => {
				// A large text size, as a person sets it (Ctrl + five times, from 100 % to 200 %: the chrome's text size,
				// kept for the device, so the frame mounted anew sets it again): the base's least width (20rem) far wider
				// than the window.
				for (let step = 0; step < 5; step++) {
					for (const type of ["keyDown", "keyUp"])
						await browser.call("Input.dispatchKeyEvent", {
							type,
							modifiers: CTRL,
							key: "=",
							code: "Equal",
							windowsVirtualKeyCode: 187,
						});
				}
				await browser.wait(`document.documentElement.style.fontSize === "200%"`);
				await browser.evaluate(`dispatchEvent(new CustomEvent("tall-view.prose"))`);
				await browser.wait(`document.querySelector("[data-tall-paragraph]") !== null`);
				return browser.evaluate<number>(`${MAIN}.scrollTop = ${MAIN}.scrollHeight - ${MAIN}.clientHeight`);
			});
		},
	);
});

/**
 * Opens a tall view in `viewport`, lets `before` scroll it (answering the position it left), applies a change of the
 * chrome in a copy of the built-in plugins, and checks the frame mounted anew puts the main area back there.
 */
async function overApply(viewport: Viewport, before: (browser: Browser) => Promise<number>): Promise<void> {
	const builtIn = await mkdtemp(join(tmpdir(), "p4-built-in-"));
	const plugins = fileURLToPath(new URL("../..", import.meta.url));
	// The built-in plugins' files without their tests.
	await cp(plugins, builtIn, {
		recursive: true,
		filter: (source) => !relative(plugins, source).split(sep).includes("test"),
	});
	const page = await openPage(
		{ viewport, as: owner, builtIn, leaveOut: ["home", "onboarding"], plugins: PLUGINS },
		context,
	);
	try {
		const { browser } = page;
		const { pi } = await thingsStore(page.server.host, context);
		await page.open(pathTo([pi], "?view=p4-test-tall-view.tall"));
		await browser.wait(
			`document.querySelector('[data-tall-row="99"]') !== null && document.documentElement.dataset.tallGo !== undefined`,
		);
		const position = await before(browser);
		await browser.evaluate(`void (window.before = ${MAIN})`);
		const frame = join(builtIn, "chrome", "frame.tsx");
		await writeFile(
			frame,
			(await readFile(frame, "utf8")).replace("data-frame={page.kind}", 'data-applied="" data-frame={page.kind}'),
		);
		await page.server.apply(context);
		await browser.wait(`document.querySelector('[data-applied] [data-tall-row="99"]') !== null`);
		assert.equal(await browser.evaluate(`${MAIN} !== window.before`), true, "the chrome's frame mounted anew");
		assert.equal(
			await browser.evaluate(`${MAIN}.scrollTop`),
			position,
			"the main area where the replaced frame left it",
		);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
		await rm(builtIn, { recursive: true, force: true });
	}
}
