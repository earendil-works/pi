// A failed upload's Retry over applies of the plugin that attaches files (`uploads.ts`, `composer.tsx`, `attachers.tsx`;
// hot swap): the owner's plugin `aaa-swap-attach` (`SWAP_ATTACH`; first in plugin order, before the files
// plugin's part, so the composer attaches through it) gives an `attach` part whose uploads fail and record which
// generation was asked. A file pasted in Deploy fix's composer fails through generation 0. The plugin applied twice:
// Retry asks generation 2, once, never a retired one; with the part gone (the plugin removed) Retry asks nothing and
// the notice says why. Another plugin giving a part of the same name in its place gets nothing. A generation that
// reports `loading` first (the composer attaches through the files plugin's part meanwhile): Retry while it loads keeps
// the failure as it was and asks nothing; once it attaches, Retry asks it. A generation that reports in a layout effect
// keeps its report (the replaced component's end clears only its own): Retry asks it. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { address, noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";
import { pasteFiles, plainFile } from "../../../test/page-uploads.ts";
import { pluginFile } from "../../../test/support.ts";

/**
 * The `attach` part, generation `GEN`: each upload fails, its generation and file recorded in `window.attachTries`. It
 * reports in `EFFECT`; with `LOADING`, `loading` first and how it attaches once the page dispatches `swap-attach-ready`.
 */
const SWAP_ATTACH = `import { defineFacet } from "@earendil-works/pi-roam/v1";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useLayoutEffect } from "react";
function Attacher({ report }: { readonly report: (report: unknown) => void }) {
	EFFECT(() => {
		const ready = () =>
			report({
				kind: "attach",
				attach: {
					upload: async (file: File) => {
						((window as { attachTries?: unknown[] }).attachTries ??= []).push([GEN, file.name]);
						return { kind: "failed", why: "refused by GEN" };
					},
				},
			});
		if (!LOADING) return ready();
		report({ kind: "loading" });
		window.addEventListener("swap-attach-ready", ready);
		return () => window.removeEventListener("swap-attach-ready", ready);
	}, [report]);
	return <span data-swap-attach="GEN" />;
}
export default defineFacet((_host, self) => {
	composerPart(self, { slot: "attach", part: "aaa-swap-attach.files", component: Attacher });
});
`;

/** How a generation of the part reports: in a passive or a layout effect, at once or `loading` first. */
type Reports = { readonly effect?: "useEffect" | "useLayoutEffect"; readonly loading?: boolean };

/** The page's recorded upload tries, each its generation and file. */
const TRIES = "window.attachTries ?? []";

/** The failures' notice, lowercased. */
const NOTICE = `document.querySelector("[data-upload-failed]")?.textContent.toLowerCase() ?? ""`;

/** What the notice says once Retry found the file's part gone. */
const GONE = "no longer available here";

/** Once Retry asked the part again, or the notice says its part is gone. */
const ANSWERED = `(${TRIES}).length === 2 || (${NOTICE}).includes(${JSON.stringify(GONE)})`;

/** Once the page rendered and ran its effects (two frames, then idle). */
const SETTLED =
	"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(() => done(true)))))";

describe("a failed upload's Retry over applies of the plugin that attaches", { skip: BROWSER_SKIP }, () => {
	it("asks the part's current generation, once, and nothing once the part is gone", async () => {
		await failedIn(async ({ w, install, retry }) => {
			const { browser } = w.page;
			await install(1);
			await install(2);
			await retry();
			await browser.wait(`(${TRIES}).length === 2`);
			await browser.wait("document.querySelector('[data-upload-retry]') !== null");
			assert.deepEqual(
				await browser.evaluate(TRIES),
				[
					[0, "crash.log"],
					[2, "crash.log"],
				],
				"generation 2 asked once, no retired one",
			);
			// The part gone: Retry asks nothing, and the notice says why.
			await removePlugin(w, "aaa-swap-attach");
			await w.page.server.apply(context);
			await browser.wait(`document.querySelector("[data-swap-attach]") === null`);
			await retry();
			await browser.wait(`(${NOTICE}).includes(${JSON.stringify(GONE)})`);
			assert.equal(await browser.evaluate(`(${TRIES}).length`), 2, "nothing asked");
		});
	});

	// Hot swap review (Astra): Retry handed the file to another plugin that gave a part of the same name.
	it("asks nothing of another plugin giving a part of the same name in the part's place", async () => {
		await failedIn(async ({ w, retry }) => {
			const { browser } = w.page;
			// One apply: the plugin removed, another giving its part's name installed.
			await removePlugin(w, "aaa-swap-attach");
			await writeFile(await sourceOf(w, "aab-swap-attach"), attacherSource(1, {}));
			await w.page.server.apply(context);
			await browser.wait(`document.querySelector('[data-swap-attach="1"]') !== null`);
			await browser.evaluate(SETTLED);
			await retry();
			await browser.wait(ANSWERED);
			assert.deepEqual(await browser.evaluate(TRIES), [[0, "crash.log"]], "the other plugin asked nothing");
			assert.ok(String(await browser.evaluate(NOTICE)).includes(GONE), "the notice says why");
		});
	});

	// Hot swap review (Astra): Retry while the part's new generation loaded said the part was gone.
	it("keeps the failure while the part's new generation loads, and asks it once it attaches", async () => {
		await failedIn(async ({ w, install, retry }) => {
			const { browser } = w.page;
			await install(1, { loading: true });
			const before = await browser.evaluate(NOTICE);
			await retry();
			await browser.evaluate(SETTLED);
			assert.equal(await browser.evaluate(NOTICE), before, "the failure as it was, not gone");
			assert.deepEqual(await browser.evaluate(TRIES), [[0, "crash.log"]], "nothing asked while it loads");
			await browser.evaluate(`window.dispatchEvent(new Event("swap-attach-ready"))`);
			await browser.evaluate(SETTLED);
			await retry();
			await browser.wait(ANSWERED);
			assert.deepEqual(await browser.evaluate(TRIES), [
				[0, "crash.log"],
				[1, "crash.log"],
			]);
		});
	});

	// Hot swap review (Astra): the replaced component's passive cleanup cleared the report its successor gave in a
	// layout effect of the same commit, so Retry said the part was gone.
	it("asks a generation that reported in a layout effect", async () => {
		await failedIn(async ({ w, install, retry }) => {
			const { browser } = w.page;
			await install(1, { effect: "useLayoutEffect" });
			await retry();
			await browser.wait(ANSWERED);
			assert.deepEqual(await browser.evaluate(TRIES), [
				[0, "crash.log"],
				[1, "crash.log"],
			]);
			assert.ok(!String(await browser.evaluate(NOTICE)).includes(GONE), "not gone");
		});
	});
});

/** A coding world on the page, its owner's plugins' root ready. */
type World = Awaited<ReturnType<typeof codingWorld>>;

/** The owner's plugin `name`'s source file, its folder and manifest made (`pluginFile`). */
function sourceOf(w: World, name: string): Promise<string> {
	return pluginFile(w.page.server.userRoot, name, "web.tsx");
}

/** The owner's plugin `name` removed: its folder whole. */
function removePlugin(w: World, name: string): Promise<void> {
	return rm(join(w.page.server.userRoot, name), { recursive: true });
}

/** The part's generation `gen`'s source, reporting as `reports` says. */
function attacherSource(gen: number, reports: Reports): string {
	return SWAP_ATTACH.replaceAll("GEN", String(gen))
		.replaceAll("EFFECT", reports.effect ?? "useEffect")
		.replaceAll("LOADING", String(reports.loading ?? false));
}

/**
 * Runs `steps` once `crash.log`, pasted in Deploy fix's composer, failed through the part's generation 0: `install`
 * applies generation `gen` and waits until the page settled, `retry` presses the failures' Retry. The page logged no
 * errors.
 */
async function failedIn(
	steps: (world: {
		readonly w: World;
		readonly install: (gen: number, reports?: Reports) => Promise<void>;
		readonly retry: () => Promise<void>;
	}) => Promise<void>,
): Promise<void> {
	const w = await codingWorld(DESKTOP);
	try {
		const { browser } = w.page;
		const install = async (gen: number, reports: Reports = {}) => {
			await writeFile(await sourceOf(w, "aaa-swap-attach"), attacherSource(gen, reports));
			await w.page.server.apply(context);
			await browser.wait(`document.querySelector('[data-swap-attach="${gen}"]') !== null`);
			await browser.evaluate(SETTLED);
		};
		await writeFile(await sourceOf(w, "aaa-swap-attach"), attacherSource(0, {}));
		await w.page.server.apply(context);
		await w.page.open(address([w.pi, w.p3, w.deployFix]));
		await browser.wait(`document.querySelector('[data-swap-attach="0"]') !== null`);
		await browser.wait(`document.querySelector("[data-composer-attach]") !== null`);
		await pasteFiles(browser, "[data-message]", [plainFile("crash.log", "x")]);
		await browser.wait("document.querySelector('[data-upload-retry]') !== null");
		assert.deepEqual(await browser.evaluate(TRIES), [[0, "crash.log"]]);
		await steps({ w, install, retry: () => browser.click("[data-upload-retry]") });
		noErrors(w);
	} finally {
		await w.close();
	}
}
