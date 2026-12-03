// The session marks probe (`session-mark.test.ts`): the page's one slot listing, on the workspace `w=`, the sessions of
// its Selection (`?probe=selection`) or the workspace's children (`?probe=children`, present ones only), each a row
// with its name and `SessionMark`, as a sidebar draws them. Test code: plain elements.

import { defineFacet } from "@earendil-works/p4/v1";
import { PageRoot, SessionMark, useRoute, useSelection, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { AllSessions } from "./views.ts";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, MarksProbe);
});

/** The probe the address names. */
function MarksProbe() {
	useRoute();
	const query = new URLSearchParams(location.search);
	const w = query.get("w") ?? "";
	return <main data-marks-probe>{query.get("probe") === "children" ? <Children w={w} /> : <Sessions w={w} />}</main>;
}

/** The Selection's rows under `w`. */
function Sessions({ w }: { readonly w: string }) {
	const rows = useSelection(AllSessions, { under: w });
	if (rows.kind !== "ready") return <p data-state={rows.kind} />;
	return (
		<ul data-rows="selection">
			{rows.rows.map((row) => (
				<li key={row.id} data-row={row.id}>
					<SessionMark row={row} />
					<span>{row.name}</span>
				</li>
			))}
		</ul>
	);
}

/** `w`'s present children. */
function Children({ w }: { readonly w: string }) {
	const held = useWorkspace(w);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined);
	if (children === undefined) return <p data-state="loading" />;
	return (
		<ul data-rows="children">
			{children.rows.map((child) =>
				child.presence.kind === "present" ? (
					<li key={child.id} data-row={child.id}>
						<SessionMark row={child.presence} />
						<span>{child.name}</span>
					</li>
				) : null,
			)}
		</ul>
	);
}
