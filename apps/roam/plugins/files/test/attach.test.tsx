// A file attached on the start screen, before any session (`attach.tsx` with the composer's held files), in a page
// (`files-composer.tsx`: the start screen's composer in Team over This device's files): the composer shows Attach, and a
// picked file uploads nothing before the send; at the send, the files go to the session it made (the case plays the start
// screen: the send handed over to the session Deploy fix), into that session's uploads on the machine it works on: the
// location chosen, or This device's home for `null`. The upload's bytes, the chip landing and the first message reaching
// the model are the browser's (`plugins/transcript/test/attach.test.ts`, `plugins/coding/test/start-attach.test.ts`).
// roam-test: plugins test/plugins/mention-kind

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { present } from "../../../test/world-page.tsx";
import { calls, type FilesComposer, filesComposer } from "./files-composer.tsx";
import { file } from "./files-page.tsx";

/**
 * The start screen's composer, its host's location at `works` of This device's home (`null`: its home), the session the
 * send makes (Deploy fix) working there.
 */
const start = (viewport: Viewport, works: string | null) =>
	filesComposer({ viewport, files: { "w/a.txt": file("a") }, start: true, works });

/** Presses Send, and plays the start screen: the send handed over to the session it made, its files upload there. */
async function sendInto(w: FilesComposer): Promise<void> {
	await w.page.user.click(await present("[data-composer-send]"));
	await waitFor(() => assert.ok(w.sent[0]?.handOver !== undefined, "the send can be handed over"));
	w.sent[0]!.handOver!(w.session);
	w.sent[0]!.answer(false);
	await waitFor(() => assert.ok(attaches(w).length > 0, "uploading in the session"));
	await w.page.loaded();
}

/** The `Files.attach` calls the page made: where each went and the name it asked for. */
const attaches = ({ page }: FilesComposer) => calls(page, "attach");

/** Picks `picked` with the composer's Attach, once it shows, as the browser's own picker gives it. */
async function pickFile(picked: File): Promise<void> {
	await present("[data-composer-attach]");
	const input = document.querySelector<HTMLInputElement>('[data-composer-field] input[type="file"]');
	assert.ok(input !== null, "Attach's picker");
	const data = new DataTransfer();
	data.items.add(picked);
	input.files = data.files;
	input.dispatchEvent(new Event("change", { bubbles: true }));
	await present('[data-upload="pending"]');
}

describe("a file attached before any session", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`uploads nothing before the send, then into the session's uploads on the machine of the location chosen (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await start(viewport, "w");
			await pickFile(new File(["png"], "shot.png", { type: "image/png" }));
			assert.deepEqual(attaches(w), [], "nothing uploaded before the send");
			await sendInto(w);
			assert.deepEqual(attaches(w), [
				{ params: { workspace: w.session, machine: w.machine }, args: { name: "shot.png" } },
			]);
		});

	it("uploads on This device where the location chosen is This device's home", async () => {
		const w = await start(DESKTOP, null);
		await pickFile(new File(["log"], "crash.log", { type: "text/plain" }));
		await sendInto(w);
		assert.deepEqual(attaches(w), [
			{ params: { workspace: w.session, machine: w.machine }, args: { name: "crash.log" } },
		]);
	});
});
