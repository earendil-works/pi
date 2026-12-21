// A plugin's own section in the coding rail (`CodingRailSections`), as a third party contributes one: Root sessions,
// order 20 (between Pinned and Places), listing the sessions right below the rail's root, each drawn through
// `RailRowView` (so it opens and has the row menu). The section holds the root's children itself: the rail
// stays mounted for the app's life (a phone's drawer keeps it while closed), so a drawer reopened sends nothing; it
// tells `window.rootSessionsHeld` the count it holds. Its header action sits between Search and Inbox.

import { IconButton } from "@earendil-works/elanor-react";
import { type ChildRow, defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { FolderIcon, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections, type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { useEffect } from "react";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [
		{ slot: "body", part: "roam-test-pins.root-sessions", order: 20, component: RootSessions },
		{ slot: "header", part: "roam-test-pins.root-action", order: 3, component: RootAction },
	]);
});

function RootAction({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	return (
		<IconButton
			aria-label="Show things"
			aria-pressed={model.thingsShown === "all"}
			data-test-root-action={root}
			onClick={() => model.showThings(model.thingsShown === "all" ? "none" : "all")}
		>
			<FolderIcon />
		</IconButton>
	);
}

/** What the section reads of the root: its children. */
const CHILDREN = ["children"] as const;

/** The page's window with what the hold has: the root's children's count, once in. */
type Held = Window & { rootSessionsHeld?: number };

/** The sessions right below the root, as rail rows; tells the window how many children it holds (the tests read it). */
function RootSessions({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const held = useWorkspace(root, CHILDREN);
	const children = held.kind === "ready" ? held.held.data.children.rows : undefined;
	useEffect(() => {
		if (children !== undefined) (window as Held).rootSessionsHeld = children.length;
	}, [children]);
	return (
		<ul data-test-root-sessions="">
			{(children ?? [])
				.filter((child) => child.kind === SessionWorkspace.name)
				.map((child) => (
					<li key={child.workspace}>
						<RailRowView model={model} row={rowOf(root, child)} />
					</li>
				))}
		</ul>
	);
}

/** A child of the root as a rail row. */
function rowOf(root: WorkspaceId, child: ChildRow): RailRow {
	return {
		kind: "workspace",
		workspace: child.workspace,
		workspaceKind: child.kind,
		name: child.name,
		path: [root, child.workspace],
		presence: child.presence,
		access: child.presence.kind === "present" ? child.presence.access : undefined,
		kinds: child.presence.kind === "present" ? child.presence.kinds : undefined,
	};
}
