// The session marks probe (`session-mark.test.ts`): the page's one slot listing, on the workspace `w=`, the sessions of
// its Selection (`?probe=selection`) or the workspace's children (`?probe=children`, present ones only), each a row
// with its name and its status mark, as a sidebar draws them: `SessionMark`'s token per row. Test code: plain
// elements.

import { defineFacet, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { useSelection, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { PageRoot, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { markOf, reasonOf, SessionMark } from "@earendil-works/pi-roam/v1/web/sessions";
import { AllSessions } from "./views.ts";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, MarksProbe);
});

/** The probe the address names. */
function MarksProbe() {
	useRoute();
	const query = new URLSearchParams(location.search);
	// The address is where the probe's ids come from: made here, once.
	const w = (query.get("w") ?? "") as WorkspaceId;
	return <main data-marks-probe>{query.get("probe") === "children" ? <Children w={w} /> : <Sessions w={w} />}</main>;
}

/** The Selection's rows under `w`. */
export function Sessions({ w }: { readonly w: WorkspaceId }) {
	const rows = useSelection(AllSessions, { workspace: w });
	if (rows.kind !== "ready") return <p data-state={rows.kind} />;
	return (
		<ul data-rows="selection">
			{rows.rows.map((row) => (
				<li key={row.row} data-row={row.row}>
					<SessionMark reason={reasonOf(row)} status={markOf(row)} />
					<span>{row.name}</span>
				</li>
			))}
		</ul>
	);
}

const CHILDREN = ["children"] as const;

/** `w`'s present children. */
export function Children({ w }: { readonly w: WorkspaceId }) {
	const held = useWorkspace(w, CHILDREN);
	if (held.kind !== "ready") return <p data-state="loading" />;
	const { children } = held.held.data;
	return (
		<ul data-rows="children">
			{children.rows.map((child) =>
				child.presence.kind === "present" ? (
					<li key={child.workspace} data-row={child.workspace}>
						<SessionMark reason={reasonOf(child.presence)} status={markOf(child.presence)} />
						<span>{child.name}</span>
					</li>
				) : null,
			)}
		</ul>
	);
}
