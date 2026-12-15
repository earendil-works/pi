// A failed upload's Retry over applies of the plugin that attaches files (`uploads.ts`, `composer.tsx`, `attachers.tsx`;
// hot swap): the owner's single-file plugin `aaa-swap-attach` (`SWAP_ATTACH`; first in plugin order, so the composer
// attaches through it) gives an `attach` part whose uploads fail and record which generation was asked. A file pasted in Deploy fix's composer fails through generation 0; the plugin is
// applied twice; Retry asks generation 2, once, never a retired one; with the part gone (the plugin removed) Retry asks
// nothing and the notice says why. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { address, noErrors } from "../../../test/coding-area.ts";
import { codingWorld } from "../../../test/coding-world.ts";
import { pasteFiles, plainFile } from "../../../test/page-uploads.ts";

/** The `attach` part, generation `GEN`: each upload fails, its generation and file recorded in `window.attachTries`. */
const SWAP_ATTACH = `import { defineFacet } from "@earendil-works/p4/v1";
import { composerPart } from "@earendil-works/p4/v1/web/transcript";
import { useEffect } from "react";
function Attacher({ report }: { readonly report: (report: unknown) => void }) {
	useEffect(() => {
		report({
			kind: "attach",
			attach: {
				upload: async (file: File) => {
					((window as { attachTries?: unknown[] }).attachTries ??= []).push([GEN, file.name]);
					return { kind: "failed", why: "refused by GEN" };
				},
			},
		});
	}, [report]);
	return <span data-swap-attach="GEN" />;
}
export default defineFacet((_host, self) => {
	composerPart(self, { slot: "attach", part: "aaa-swap-attach.files", attacher: Attacher });
});
`;

/** The page's recorded upload tries, each its generation and file. */
const TRIES = "window.attachTries ?? []";

describe("a failed upload's Retry over applies of the plugin that attaches", { skip: BROWSER_SKIP }, () => {
	it("asks the part's current generation, once, and nothing once the part is gone", async () => {
		const w = await codingWorld(DESKTOP);
		try {
			const { browser } = w.page;
			const file = join(w.page.server.userRoot, "aaa-swap-attach.web.tsx");
			const install = async (gen: number) => {
				await writeFile(file, SWAP_ATTACH.replaceAll("GEN", String(gen)));
				await w.page.server.apply(context);
				await browser.wait(`document.querySelector('[data-swap-attach="${gen}"]') !== null`);
			};
			await mkdir(w.page.server.userRoot, { recursive: true });
			await writeFile(file, SWAP_ATTACH.replaceAll("GEN", "0"));
			await w.page.server.apply(context);
			await w.page.open(address([w.pi, w.p3, w.deployFix]));
			await browser.wait(`document.querySelector('[data-swap-attach="0"]') !== null`);
			await browser.wait(`document.querySelector("[data-composer-attach]") !== null`);
			await pasteFiles(browser, "[data-message]", [plainFile("crash.log", "x")]);
			await browser.wait("document.querySelector('[data-upload-retry]') !== null");
			assert.deepEqual(await browser.evaluate(TRIES), [[0, "crash.log"]]);
			await install(1);
			await install(2);
			await browser.click("[data-upload-retry]");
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
			await rm(file);
			await w.page.server.apply(context);
			await browser.wait(`document.querySelector("[data-swap-attach]") === null`);
			await browser.click("[data-upload-retry]");
			await browser.wait(
				`document.querySelector("[data-upload-failed]")?.textContent.toLowerCase().includes("what took the file here is gone") === true`,
			);
			assert.equal(await browser.evaluate(`(${TRIES}).length`), 2, "nothing asked");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
