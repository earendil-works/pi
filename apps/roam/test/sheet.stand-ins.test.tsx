// `useSheet` on page stand-ins (`src/api/v1/web/sheet.ts`; the coordinator alone is `sheet.test.ts`'s): an `open` its
// component calls after it went (an async continuation holding the function, also one that runs right after the
// unmount's commit, before its passive cleanup) pushes no stack's entry nothing would draw, and tells its opener at once
// that the sheet ended; while the component lives, the same function opens, also from a child's mount effect under
// StrictMode, whose replayed mount keeps the parent's sheets. A dialog mounted after a sibling correcting the address
// (to where the page is, elsewhere, in a layout effect) stays open through StrictMode's replay, one push, and closes
// once when it goes; a dialog going in the commit another opens closes before the other's push.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { redirect, type Sheet, useSheet } from "@earendil-works/pi-roam/v1/web";
import { useDialog } from "@earendil-works/pi-roam/v1/web/kit";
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
			let setups = 0;
			const left = Promise.withResolvers<void>();
			function Owner() {
				const sheet = useSheet();
				useLayoutEffect(() => {
					open = sheet.open;
					setups += 1;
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
			// Once StrictMode replayed the mount (a turn after its passive effects): its layout cleanup is no unmount's.
			await waitFor(() => assert.equal(setups, 2));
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

/** Corrects the address to `to` as it mounts, in a passive effect or a layout one. */
function Correcting({ to, layout }: { readonly to: string; readonly layout: boolean }) {
	(layout ? useLayoutEffect : useEffect)(() => redirect(to), [to]);
	return null;
}

/** A dialog until its sheet ends, then "closed"; each end counted in `ended`. */
function Dialog({ ended }: { readonly ended: { count: number } }) {
	const [shown, show] = useState(true);
	return shown ? (
		<DialogSheet
			onClose={() => {
				ended.count += 1;
				show(false);
			}}
		/>
	) : (
		<p>closed</p>
	);
}

/** The dialog's sheet, open from its mount. */
function DialogSheet({ onClose }: { readonly onClose: () => void }) {
	const { open } = useDialog(onClose);
	return open ? <p>dialog</p> : null;
}

describe("a sheet beside a sibling correcting the address", () => {
	// Astra, ERNDL-1789 M6: StrictMode's replayed mount left the dialog to be released, and the sibling's replayed
	// correction released it before the dialog connected again: the dialog closed, ended twice.
	for (const [mode, to, layout] of [
		["to the address the page is at", "/w/pi", false],
		["to another address", "/w/pi/other", false],
		["in a layout effect", "/w/pi/other", true],
	] as const) {
		it(`stays open when the correction (${mode}) mounts before it; closes once when it goes`, async () => {
			const page = await pageStandIns({ address: "/w/pi" }, context);
			try {
				const ended = { count: 0 };
				const start = page.log.moves.length;
				page.render(
					<>
						<Correcting layout={layout} to={to} />
						<Dialog ended={ended} />
					</>,
				);
				await page.screen.findByText("dialog");
				await new Promise((turn) => setTimeout(turn, 0));
				assert.equal(ended.count, 0, "the dialog not ended by the sibling's replayed correction");
				assert.ok(page.screen.queryByText("dialog") !== null, "the dialog still open");
				assert.deepEqual(
					page.log.moves.slice(start).filter(({ kind }) => kind === "push").length,
					1,
					"one push: the dialog's",
				);
				page.render(<Correcting layout={layout} to={to} />);
				await waitFor(() => assert.equal(page.history.index, 0, "back off the dialog's entry"));
				assert.equal(ended.count, 1, "ended once, at its removal");
				assert.deepEqual(page.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}

	it("closes a dialog going in the commit another opens, before the other's push", async () => {
		const page = await pageStandIns({ address: "/w/pi" }, context);
		try {
			const first = { count: 0 };
			const second = { count: 0 };
			page.render(<Dialog ended={first} key="first" />);
			await page.screen.findByText("dialog");
			const start = page.log.moves.length;
			page.render(<Dialog ended={second} key="second" />);
			await waitFor(() =>
				assert.deepEqual(
					page.log.moves.slice(start).map(({ kind }) => kind),
					["traverse", "push"],
					"the first's close back, then the second's push",
				),
			);
			assert.deepEqual([first.count, second.count], [1, 0], "the first ended, the second open");
			assert.ok(page.screen.queryByText("dialog") !== null, "the second dialog shows");
			assert.deepEqual(page.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
