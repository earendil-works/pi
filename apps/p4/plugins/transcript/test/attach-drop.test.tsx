// The view's drop zone (`attach-drop.tsx`) on page stand-ins: files dragged over it while its composer can attach show
// the scrim; the composer ceasing to attach mid-drag takes the scrim away at the next drag event.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import { AttachDropZone } from "../attach-drop.tsx";
import type { ComposerHandle } from "../contract.web.ts";

/** A drag of files over `element`. */
const dragFiles = (element: Element) => fireEvent.dragOver(element, { dataTransfer: { types: ["Files"] } });

describe("the view's drop zone", () => {
	// Page audit round 2 (transcript-a P8): losing the attach part mid-drag left the scrim until a leave or a drop.
	it("drops its scrim once the composer no longer attaches", async () => {
		const page = await pageStandIns({}, context);
		try {
			const handle: { current: ComposerHandle | null } = { current: { quote: () => {}, attach: () => {} } };
			page.render(
				<AttachDropZone to={handle}>
					<p data-inside="">transcript</p>
				</AttachDropZone>,
			);
			const zone = await waitFor(() => {
				const found = document.querySelector("[data-attach-drop]");
				assert.ok(found !== null);
				return found;
			});
			const shown = () => document.querySelector("[data-attach-drop-scrim]")?.hasAttribute("data-shown");
			dragFiles(zone);
			await waitFor(() => assert.equal(shown(), true));
			handle.current = { quote: () => {}, attach: undefined };
			dragFiles(zone);
			await waitFor(() => assert.equal(shown(), false));
		} finally {
			await page.close(context);
		}
	});
});
