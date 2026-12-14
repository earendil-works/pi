// `useSheet` on page stand-ins (`src/api/v1/web/sheet.ts`; the coordinator alone is `sheet.test.ts`'s): an `open` its
// component calls after it unmounted (an async continuation holding the function) pushes no stack's entry nothing would
// draw, and tells its opener at once that the sheet ended; while the component lives, the same function opens.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type Sheet, useSheet } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect } from "react";

/** A component handing its sheets up, as an async handler keeps them past its await. */
function Opener({ kept }: { readonly kept: (sheet: Sheet) => void }) {
	const sheet = useSheet();
	useEffect(() => kept(sheet), [kept, sheet]);
	return sheet.isOpen("late") ? <p data-case="open">open</p> : null;
}

describe("useSheet's open", () => {
	// Page audit round 2 (base-web P8): a late open after its component unmounted pushed a stack's entry that no
	// component drew, so the next Back seemed to do nothing.
	it("after its component unmounted pushes nothing and tells its opener at once; while it lives it opens", async () => {
		const page = await pageStandIns({}, context);
		try {
			let sheet: Sheet | undefined;
			const kept = (each: Sheet) => {
				sheet = each;
			};
			page.render(<Opener kept={kept} />);
			await waitFor(() => assert.ok(sheet !== undefined));
			const open = sheet!.open;
			open("late");
			await waitFor(() => assert.ok(document.querySelector('[data-case="open"]') !== null));
			sheet!.close();
			await waitFor(() => assert.equal(page.history.index, 0));
			page.render(null);
			// The unmount commits on React's schedule, not in `render`.
			await new Promise((resolve) => setTimeout(resolve, 20));
			const moves = page.log.moves.length;
			let ended = 0;
			open("late", { ended: () => ended++ });
			await new Promise((resolve) => setTimeout(resolve, 20));
			assert.deepEqual([page.log.moves.length - moves, ended, page.history.index], [0, 1, 0]);
		} finally {
			await page.close(context);
		}
	});
});
