// A redesign of one pane tab (test code): `PaneTab` replaced through `Components` with `replaces`, drawn inside the
// built-in band. Its root spreads the tab's `mark` (a drop finds the tabs by it); its title shows the pane and starts
// the drag, its × closes through the layout's host.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { PaneTab, type PaneTabProps } from "@earendil-works/pi-roam/v1/web/layout";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(PaneTab, MyTab, { replaces: true })]);
});

/** The replaced tab: its title and, where it may close, its ×. */
function MyTab({ tab, actions }: PaneTabProps) {
	return (
		<span {...tab.mark} data-test-my-tab={tab.active ? "active" : ""}>
			<button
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
	);
}
