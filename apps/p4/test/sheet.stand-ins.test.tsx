// `useSheet` on page stand-ins (`src/api/v1/web/sheet.ts`; the coordinator alone is `sheet.test.ts`'s): an `open` its
// component calls after it went (an async continuation holding the function, also one that runs right after the
// unmount's commit, before its passive cleanup) pushes no stack's entry nothing would draw, and tells its opener at once
// that the sheet ended; while the component lives, the same function opens, also from a child's mount effect under
// StrictMode, whose replayed mount keeps the parent's sheets.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type Sheet, useSheet } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { StrictMode, startTransition, useEffect, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";

/**
 * A component handing its sheets up, as an async handler keeps them past its await; `living` told it is mounted, and
 * not, after its sheets' cleanup.
 */
function Opener({
	kept,
	living,
}: {
	readonly kept: (sheet: Sheet) => void;
	readonly living: (alive: boolean) => void;
}) {
	const sheet = useSheet();
	useEffect(() => kept(sheet), [kept, sheet]);
	// Declared after `useSheet`'s: its cleanup runs after the sheets'. Told mounted again at StrictMode's replayed mount.
	useEffect(() => {
		living(true);
		return () => living(false);
	}, [living]);
	return sheet.isOpen("late") ? <p data-case="open">open</p> : null;
}

describe("useSheet's open", () => {
	// Page audit round 2 (base-web P8): a late open after its component unmounted pushed a stack's entry that no
	// component drew, so the next Back seemed to do nothing.
	it("after its component unmounted pushes nothing and tells its opener at once; while it lives it opens", async () => {
		const page = await pageStandIns({}, context);
		try {
			let sheet: Sheet | undefined;
			let unmounted = false;
			const kept = (each: Sheet) => {
				sheet = each;
			};
			const living = (alive: boolean) => {
				unmounted = !alive;
			};
			page.render(<Opener kept={kept} living={living} />);
			await waitFor(() => assert.ok(sheet !== undefined));
			const open = sheet!.open;
			open("late");
			await waitFor(() => assert.ok(document.querySelector('[data-case="open"]') !== null));
			sheet!.close();
			await waitFor(() => assert.equal(page.history.index, 0));
			page.render(null);
			await waitFor(() => assert.ok(unmounted));
			const moves = page.log.moves.length;
			let ended = 0;
			open("late", { ended: () => ended++ });
			assert.deepEqual(
				[page.log.moves.length - moves, ended, page.history.index],
				[0, 1, 0],
				"a late open moves nothing and tells its opener",
			);
		} finally {
			await page.close(context);
		}
	});

	// Astra, base59 M1 review: the component's lifetime ended only in its passive cleanup, so a continuation running
	// right after the unmount's commit (here from its layout cleanup's promise) still pushed.
	it("from a continuation right after the unmount's commit, before its passive cleanup, pushes nothing", async () => {
		const page = await pageStandIns({}, context);
		try {
			let open: Sheet["open"] | undefined;
			let end: (() => void) | undefined;
			let ending = false;
			const left = Promise.withResolvers<void>();
			function Owner() {
				const sheet = useSheet();
				useLayoutEffect(() => {
					open = sheet.open;
					// The unmount's layout cleanup, not StrictMode's replayed one at the mount.
					return () => {
						if (ending) left.resolve();
					};
				}, [sheet.open]);
				return null;
			}
			function Host() {
				const [shown, show] = useState(true);
				end = () => startTransition(() => show(false));
				return shown ? <Owner /> : null;
			}
			page.render(<Host />);
			await waitFor(() => assert.ok(open !== undefined));
			const moves = page.log.moves.length;
			let ended = 0;
			ending = true;
			end!();
			await left.promise;
			open!("late", { ended: () => ended++ });
			assert.deepEqual([page.log.moves.length - moves, ended], [0, 1], "an open after the commit moves nothing");
		} finally {
			await page.close(context);
		}
	});

	// Astra, base59 M1 review: StrictMode's replayed mount cleared the lifetime flag, so a child opening its parent's
	// sheet from its replayed mount effect was ignored.
	it("from a child's mount effect under StrictMode opens, its replay included", async () => {
		const page = await pageStandIns({}, context);
		const root = createRoot(document.createElement("div"));
		try {
			let mounts = 0;
			let sheet: Sheet | undefined;
			function Child({ open }: { readonly open: Sheet["open"] }) {
				useEffect(() => {
					mounts++;
					open("new");
				}, [open]);
				return null;
			}
			function Host() {
				sheet = useSheet();
				return <Child open={sheet.open} />;
			}
			root.render(
				<StrictMode>
					<Host />
				</StrictMode>,
			);
			await waitFor(() => assert.equal(mounts, 2, "the mount and its replay"));
			await waitFor(() => assert.ok(sheet!.isOpen("new"), "the replayed child's sheet is open"));
		} finally {
			root.unmount();
			await page.close(context);
		}
	});
});
