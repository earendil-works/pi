// The Super Admin bench's view (bench/admin.ts): an all-workspace view, `p4-bench-admin-grid.panes`, a nested pane grid
// of five panes, each a short list, hosted in one of the bench's ten tabs. Bench code: plain elements with `data-`
// hooks.

import { defineFacet, Translations } from "@earendil-works/p4/v1";
import {
	type PaneId,
	PaneLayout,
	type PaneNode,
	paneTree,
	parsePaneTree,
	useStoredGrid,
	type WorkspaceViewProps,
	workspaceView,
} from "@earendil-works/p4/v1/web";
import { PanesView } from "./contract.ts";
import { adminGridPlugin } from "./plugin.ts";

/** The view's title, a catalog of its own. */
const messages = adminGridPlugin.messages({ en: { panes: "Panes" } });

/** The five panes' ids, made here, where the layout gets them. */
const PANES = ["p1", "p2", "p3", "p4", "p5"] as PaneId[];

/** Each pane's twenty rows. */
const ROWS = Array.from({ length: 20 }, (_, row) => `row ${row}`);

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	workspaceView(self, { view: PanesView, title: messages.message("panes"), View: Panes });
});

/** Five panes in a nested grid, the first focused; each a list of twenty rows. */
function Panes({ workspace }: WorkspaceViewProps) {
	const [tree, setTree] = useStoredGrid<PaneNode>(`admin-grid.${workspace}`, {
		parse: parsePaneTree,
		initial: paneTree(PANES),
	});
	const panes = PANES.map((pane) => ({
		pane,
		title: pane,
		closable: false,
		render: () => (
			<ul data-admin-grid-pane={pane}>
				{ROWS.map((row) => (
					<li key={row}>{`${pane} ${row}`}</li>
				))}
			</ul>
		),
	}));
	return (
		<div data-admin-grid={workspace} style={{ height: 400 }}>
			<PaneLayout
				panes={panes}
				tree={tree}
				onChange={setTree}
				focused={PANES[0]}
				onFocus={() => {}}
				onClose={() => {}}
			/>
		</div>
	);
}
