// A draft's uploads (`uploads.ts`) on page stand-ins: a send holding an upload chip whose upload this code doesn't run
// (the code before a reload of the plugin started it: the slot keeps its state, the new code has no job for it) sends
// nothing and says so, never the chip's name as the file.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { plugin, type SlotValue, slotOf } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import type { Message } from "../chips.tsx";
import { type DraftStore, useDraftStore } from "../draft.ts";
import { type DraftUploads, useDraftUploads } from "../uploads.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** The uploads' slot as the code before a reload declared it, and its part for Anna's draft `notes`. */
const Uploads = plugin("pi.transcript").pageSlot<SlotValue>("uploads", { initial: undefined });
const PART = `pi.transcript.uploads:${anna}:notes`;

/** An upload chip in the draft. */
const CHIP = { kind: "upload", id: "chip-1", label: "crash.log" } as const;

let uploads: DraftUploads | undefined;
let store: DraftStore | undefined;

/** Renders Anna's draft `notes`, keeping its store and uploads. */
function Probe() {
	store = useDraftStore(anna, "notes");
	uploads = useDraftUploads(anna, "notes", store);
	return null;
}

describe("a draft's uploads", () => {
	let page: PageStandIns | undefined;

	afterEach(async () => {
		await page?.close(context);
		page = undefined;
	});

	// Page audit round 2 (transcript-a P7): a send after a reload took the chip with no job as landed: the filename
	// went as plain text and the draft cleared.
	it("sends nothing while a chip's upload is the code before a reload's, and says so", async () => {
		page = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		// What the code before the reload left: the chip uploading, its job gone with that code.
		slotOf(page.host, Uploads, PART).set({
			states: { [CHIP.id]: { kind: "uploading", sent: 10, size: 100 } },
			leftOut: [],
			failedDismissed: false,
			notices: { failed: [], leftOut: [] },
		});
		page.render(<Probe />);
		await waitFor(() => assert.ok(uploads !== undefined));
		const message: Message = ["see ", CHIP];
		store!.edit(message);
		assert.equal(uploads!.sending(message).kind, "stranded");
		assert.deepEqual(uploads!.notices().stranded, ["crash.log"]);
		uploads!.dismissStranded();
		assert.equal(uploads!.notices().stranded?.length ?? 0, 0);
	});
});
