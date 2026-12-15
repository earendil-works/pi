// A file attached on the start screen, before any session (`attach.tsx`), on page stand-ins (`composer-stand-ins.tsx`:
// the start screen's composer in Team over This device's files): the composer shows Attach, and a picked file uploads
// into Team's uploads on the machine the session made there would work on, the location its host chose or This
// device's home for `null`. The upload's bytes, the chip landing and the first message reaching the model are the
// browser's (`plugins/transcript/test/attach.test.ts`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { TEAM } from "../../../test/mentions-stand-ins.ts";
import { Files } from "../contract.ts";
import { filesComposer, MACHINE } from "./composer-stand-ins.tsx";
import { FakeFiles } from "./files-stand-in.ts";

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The start screen's composer, its host's location at `folder` on This device (`null`: its home). */
async function start(viewport: typeof DESKTOP, folder: string | null): Promise<PageStandIns> {
	const files = new FakeFiles("/home/anna", { "/w/a.txt": { kind: "file", text: "a" } });
	const opened = await filesComposer(viewport, files, { kind: "start", folder }, context, (each) => {
		page = each;
	});
	return opened.page;
}

/** The `Files.attach` calls the page made: where each went and the name it asked for. */
const attaches = (p: PageStandIns) =>
	p.log.calls
		.filter((call) => call.contract === Files.name && call.method === "attach")
		.map((call) => ({ params: call.params, args: call.args }));

/** Picks `file` with the composer's Attach, once it shows. */
async function picked(p: PageStandIns, file: File): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-composer-attach]") !== null, "Attach shows"));
	const input = document.querySelector<HTMLInputElement>('[data-composer-field] input[type="file"]');
	assert.ok(input !== null, "Attach's picker");
	await p.user.upload(input, file);
}

describe("a file attached before any session, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`uploads into the place's uploads on the machine of the location its host chose (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const p = await start(viewport, "/w");
			await picked(p, new File(["png"], "shot.png", { type: "image/png" }));
			await waitFor(() =>
				assert.deepEqual(attaches(p), [
					{ params: { workspace: TEAM, machine: MACHINE }, args: { name: "shot.png" } },
				]),
			);
		});

	it("uploads on This device where its host chose This device's home", async () => {
		const p = await start(DESKTOP, null);
		await picked(p, new File(["log"], "crash.log", { type: "text/plain" }));
		await waitFor(() =>
			assert.deepEqual(attaches(p), [
				{ params: { workspace: TEAM, machine: MACHINE }, args: { name: "crash.log" } },
			]),
		);
	});
});
