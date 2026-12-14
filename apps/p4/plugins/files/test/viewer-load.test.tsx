// A viewer's load on page stand-ins (`viewer-load.ts`): asked once per file, never again for another language (a sound
// would restart, a picture be fetched again), its failure still said in the reader's words; another file's load goes at
// once while the one before is still out (aborted), never refused for it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { ViewedFile, ViewerStatus } from "../contract.web.ts";
import { type Loaded, useViewerLoad } from "../viewer-load.ts";

const pi = ids.workspace("pi");

/** The file the viewer shows. */
const FILE = { name: "song.wav", path: "/r/song.wav", size: 1 } as ViewedFile;

/** Each load asked, in order. */
let loads: Context[] = [];

/** A load that answers the file's address at once. */
async function addressOf(file: ViewedFile, ctx: Context): Promise<Loaded<string>> {
	loads.push(ctx);
	return { value: `blob:${file.path}` };
}

/** The statuses the viewer reported. */
let statuses: ViewerStatus[] = [];

/** Records a status (one function for the test). */
function onStatus(status: ViewerStatus): void {
	statuses.push(status);
}

/** A viewer drawing what it loaded. */
function Viewer() {
	const url = useViewerLoad(FILE, addressOf, onStatus);
	return <output data-loaded="">{url ?? ""}</output>;
}

describe("a viewer's load", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		loads = [];
		statuses = [];
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, builtIns: ["translations-de"] },
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit: the load's effect depended on the error's words, one function per language.
	it("is asked once per file, also across a change of language", async () => {
		page.render(<Viewer />);
		await waitFor(() => assert.equal(document.querySelector("[data-loaded]")?.textContent, "blob:/r/song.wav"));
		page.behavior.setLanguage("de");
		await new Promise((turn) => setTimeout(turn, 100));
		assert.equal(loads.length, 1);
		assert.equal(loads[0]?.abortSignal?.aborted, false);
		assert.deepEqual(statuses, []);
		assert.deepEqual(page.errors, []);
	});

	// b1793, milestone 5: through a busy-guarded run, the next file's load was refused while the aborted one was out.
	it("loads the next file at once while the one before is still out", async () => {
		const held = Promise.withResolvers<void>();
		const asked: string[] = [];
		const slowFirst = async (file: ViewedFile, ctx: Context): Promise<Loaded<string>> => {
			asked.push(file.path);
			loads.push(ctx);
			if (file === FILE) await held.promise;
			return { value: `blob:${file.path}` };
		};
		const NEXT = { name: "next.wav", path: "/r/next.wav", size: 1 } as ViewedFile;
		function Shown({ file }: { readonly file: ViewedFile }) {
			const url = useViewerLoad(file, slowFirst, onStatus);
			return <output data-loaded="">{url ?? ""}</output>;
		}
		page.render(<Shown file={FILE} />);
		await waitFor(() => assert.equal(asked.length, 1));
		page.render(<Shown file={NEXT} />);
		await waitFor(() => assert.equal(document.querySelector("[data-loaded]")?.textContent, "blob:/r/next.wav"));
		assert.deepEqual(asked, ["/r/song.wav", "/r/next.wav"], "the next file asked while the first was out");
		assert.equal(loads[0]?.abortSignal?.aborted, true, "the first load aborted");
		held.resolve();
		assert.deepEqual(page.errors, []);
	});
});
