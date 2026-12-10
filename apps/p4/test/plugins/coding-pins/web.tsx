// A plugin's own section in the coding rail (`CodingRailSections`), as a third party contributes one: "Pinned", order
// 20 (between Active and Places), listing the sessions right below the rail's root, each drawn through `RailRowView`
// (so it opens and has the row menu). Its `Hold` holds the root's children for the app's life (the frame renders it),
// and the section reads the same hold, so a phone's drawer reopened sends nothing; it tells `window.pinnedHeld` the
// count it holds. Test code: `data-` hooks.

import { type ChildRow, defineFacet, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { CodingRailSections, type RailRow, RailRowView } from "@earendil-works/p4/v1/web/coding";
import { useEffect } from "react";
import type { RailModel } from "../../../plugins/coding/rail-model.ts";

export default defineFacet((_host, self) => {
	self.contribute(CodingRailSections, [{ id: "p4-test-pins.pinned", order: 20, Section: Pinned, Hold: PinnedHold }]);
});

/** The hold's follow set: the root's children. */
const CHILDREN = { follow: ["children"] } as const;

/** The page's window with what the hold has: the root's children's count, once in. */
type Held = Window & { pinnedHeld?: number };

/** Holds the root's children for the app's life; tells the window how many (the tests read it). */
function PinnedHold({ root }: { readonly root: WorkspaceId }) {
	const held = useWorkspace(root, CHILDREN);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined)?.rows;
	useEffect(() => {
		if (children !== undefined) (window as Held).pinnedHeld = children.length;
	}, [children]);
	return null;
}

/** The sessions right below the root, as rail rows. */
function Pinned({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const held = useWorkspace(root, CHILDREN);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined)?.rows ?? [];
	return (
		<ul data-test-pinned="">
			{children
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
	};
}
