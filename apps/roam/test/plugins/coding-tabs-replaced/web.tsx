// A redesign of a session's tabs on a phone (test code): `SessionStripView` replaced through `Components` with
// `replaces` by no strip, but a title bar item (`roam-test.tabs`, a button counting the open views) and a drawer at the
// screen's end, opened by that button or a swipe toward the start across the session's area (`useDrawerSwipe`), its
// sheet Back closes. The drawer lists the open views (show, close), the session's things not open (open) and the side
// entries the "+" offers (open), all from the area's tabs (`SessionTabs`); a pick moves while the sheet is open, so the
// move takes the sheet's entry.

import { Drawer } from "@earendil-works/elanor-react";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, useNarrowViewport, useSheet } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { SessionStripView, type SessionTabs, useDrawerSwipe } from "@earendil-works/pi-roam/v1/web/coding";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(SessionStripView, MyTabs, { replaces: true })]);
});

/** The drawer's sheet. */
const SHEET = "tabs";

/** No strip: the bar's button and the drawer over `tabs`. */
function MyTabs({ tabs }: { readonly tabs: SessionTabs }) {
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const open = sheet.isOpen(SHEET);
	const swipe = useDrawerSwipe({
		side: "end",
		within: tabs.area,
		enabled: narrow,
		open,
		onOpen: () => sheet.open(SHEET),
	});
	return (
		<>
			<TitleBarItem id="roam-test.tabs">
				<button data-test-tabs={tabs.views.length} onClick={() => sheet.open(SHEET)} type="button">
					{tabs.views.length}
				</button>
			</TitleBarItem>
			<Drawer.Root
				onOpenChange={(next) => (next ? undefined : sheet.close())}
				open={open || swipe.swiping}
				swipeDirection="right"
			>
				<Drawer.Portal keepMounted>
					<Drawer.Backdrop ref={swipe.backdrop} />
					<Drawer.Viewport>
						<Drawer.Popup data-test-tabs-drawer={open ? "open" : "closed"} ref={swipe.popup}>
							<Drawer.Title>Views</Drawer.Title>
							{tabs.views.map((view) => (
								<div data-test-view={view.pane} key={view.pane}>
									<button
										data-test-show={view.shown ? "shown" : ""}
										onClick={() => tabs.show(view.pane)}
										type="button"
									>
										{view.title}
									</button>
									{view.closable ? (
										<button data-test-close={view.pane} onClick={() => tabs.close([view.pane])} type="button">
											Close
										</button>
									) : null}
								</div>
							))}
							{tabs.things.kind === "ready"
								? tabs.things.rows.map((row) => (
										<button
											data-test-thing={row.thing}
											key={row.thing}
											onClick={() => tabs.open({ kind: "thing", thing: row.thing })}
											type="button"
										>
											{row.name}
										</button>
									))
								: null}
							{tabs.entries.map((entry) => (
								<button
									data-test-entry={entry.part}
									key={entry.part}
									onClick={() => tabs.open({ kind: "part", part: entry.part })}
									type="button"
								>
									{entry.title}
								</button>
							))}
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
		</>
	);
}
