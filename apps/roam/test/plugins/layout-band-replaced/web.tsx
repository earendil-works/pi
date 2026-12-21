// A redesign of the pane band (test code): `PaneTabBar` replaced through `Components` with `replaces`, for every pane
// layout. Its root spreads the layout's `band` (presses there focus no pane, a tab dropped there joins the group), each
// tab its `mark` (a drop finds its place by them); a tab's press shows its pane and starts its drag, its × closes
// through the host; the host's end after the tabs.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { PaneTabBar, type PaneTabBarProps } from "@earendil-works/pi-roam/v1/web/layout";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(PaneTabBar, MyBand, { replaces: true })]);
});

/** The replaced band: a plain row of tabs, the host's end after them. */
function MyBand({ band, tabs, insertBefore, end, actions }: PaneTabBarProps) {
	return (
		<div {...band} data-test-my-band="">
			{tabs.map((tab) => (
				<span key={tab.pane}>
					{insertBefore === tab.pane ? <i data-test-my-insert="" /> : null}
					<button
						{...tab.mark}
						data-test-my-tab={tab.active ? "active" : ""}
						onClick={() => actions.show(tab.pane)}
						onPointerDown={(event) => actions.drag(tab.pane, event)}
						type="button"
					>
						{tab.title}
					</button>
					{tab.closable ? (
						<button data-test-my-close={tab.pane} onClick={() => actions.close([tab.pane])} type="button">
							×
						</button>
					) : null}
				</span>
			))}
			{end}
		</div>
	);
}
