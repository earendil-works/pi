// A file attached on the start screen, before any session (`attach.tsx` with the composer's held files), on page
// stand-ins (`composer-stand-ins.tsx`: the start screen's composer in Team over This device's files): the composer
// shows Attach, and a picked file uploads nothing before the send; at the send, the files go to the session it made
// (the case plays the start screen: the send handed over to the session Deploy fix), into that session's uploads on the
// machine it works on: the location chosen, or This device's home for `null`. The upload's bytes, the chip landing
// and the first message reaching the model are the browser's (`plugins/transcript/test/attach.test.ts`,
// `plugins/coding/test/start-attach.test.ts`).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { SESSION } from "../../../test/mentions-stand-ins.ts";
import { Files } from "../contract.ts";
import { type FilesComposer, filesComposer, MACHINE } from "./composer-stand-ins.tsx";
import { FakeFiles } from "./files-stand-in.ts";

let page: PageStandIns | undefined;
let composer: FilesComposer | undefined;

afterEach(async () => {
	const opened = page;
	const beside = composer;
	page = undefined;
	composer = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
		await beside?.close(context);
	}
});

/**
 * The start screen's composer, its host's location at `folder` on This device (`null`: its home), the session the
 * send makes (Deploy fix) working there.
 */
async function start(viewport: typeof DESKTOP, folder: string | null): Promise<FilesComposer> {
	const files = new FakeFiles("/home/anna", { "/w/a.txt": { kind: "file", text: "a" } });
	composer = await filesComposer(viewport, files, { kind: "start", folder }, context, (each) => {
		page = each;
	});
	return composer;
}

/**
 * Presses Send, and plays the start screen: the send handed over to the session it made, its files upload there (they
 * fail to land here).
 */
async function sendInto(opened: FilesComposer): Promise<void> {
	await opened.page.user.click(document.querySelector<HTMLElement>("[data-composer-send]")!);
	await waitFor(() => assert.ok(opened.sent[0]?.handOver !== undefined, "the send can be handed over"));
	opened.sent[0]!.handOver!(SESSION);
	opened.sent[0]!.answer(false);
	await waitFor(() => assert.ok(attaches(opened.page).length > 0, "uploading in the session"));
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
		it(`uploads nothing before the send, then into the session's uploads on the machine of the location chosen (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const opened = await start(viewport, "/w");
			await picked(opened.page, new File(["png"], "shot.png", { type: "image/png" }));
			await waitFor(() => assert.ok(document.querySelector('[data-upload="pending"]') !== null, "held"));
			assert.deepEqual(attaches(opened.page), [], "nothing uploaded before the send");
			await sendInto(opened);
			assert.deepEqual(attaches(opened.page), [
				{ params: { workspace: SESSION, machine: MACHINE }, args: { name: "shot.png" } },
			]);
		});

	it("uploads on This device where the location chosen is This device's home", async () => {
		const opened = await start(DESKTOP, null);
		await picked(opened.page, new File(["log"], "crash.log", { type: "text/plain" }));
		await waitFor(() => assert.ok(document.querySelector('[data-upload="pending"]') !== null, "held"));
		await sendInto(opened);
		assert.deepEqual(attaches(opened.page), [
			{ params: { workspace: SESSION, machine: MACHINE }, args: { name: "crash.log" } },
		]);
	});
});
