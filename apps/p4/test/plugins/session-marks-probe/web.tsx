// The session marks probe (`session-mark.test.ts`): the page's one slot listing, on the workspace `w=`, the sessions of
// its Selection (`?probe=selection`) or the workspace's children (`?probe=children`, present ones only), each a row
// with its name and its status mark, as a sidebar draws them: the list takes `SessionMark`'s component once
// (`useComponent`) and draws it per row. It counts the page's reads of the components' registry in
// `document.body.dataset.componentReads`, so a test sees whether rows read it each. Test code: plain elements.

import { defineFacet, type Host, type P4Principal, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	Components,
	PageRoot,
	useComponent,
	useHost,
	useRoute,
	useSelection,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { AllSessions } from "./views.ts";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, MarksProbe);
});

/** The page's host with its reads of `Components` counted (wrapped once per page). */
function countReads(host: Host<P4Principal>): void {
	if (document.body.dataset.componentReads !== undefined) return;
	document.body.dataset.componentReads = "0";
	const registry = host.registry.bind(host);
	host.registry = ((type: unknown, context: Parameters<typeof registry>[1]) => {
		if (type === Components)
			document.body.dataset.componentReads = String(Number(document.body.dataset.componentReads) + 1);
		// The wrapper passes every registry through unchanged; only the count is its own.
		return registry(type as Parameters<typeof registry>[0], context);
	}) as typeof host.registry;
}

/** The probe the address names. */
function MarksProbe() {
	countReads(useHost<P4Principal>());
	useRoute();
	const query = new URLSearchParams(location.search);
	// The address is where the probe's ids come from: made here, once.
	const w = (query.get("w") ?? "") as WorkspaceId;
	return <main data-marks-probe>{query.get("probe") === "children" ? <Children w={w} /> : <Sessions w={w} />}</main>;
}

/** The Selection's rows under `w`. */
function Sessions({ w }: { readonly w: WorkspaceId }) {
	const Mark = useComponent(SessionMark);
	const rows = useSelection(AllSessions, { workspace: w });
	if (rows.kind !== "ready") return <p data-state={rows.kind} />;
	return (
		<ul data-rows="selection">
			{rows.rows.map((row) => (
				<li key={row.row} data-row={row.row}>
					{Mark && <Mark row={row} />}
					<span>{row.name}</span>
				</li>
			))}
		</ul>
	);
}

/** `w`'s present children. */
function Children({ w }: { readonly w: WorkspaceId }) {
	const Mark = useComponent(SessionMark);
	const held = useWorkspace(w);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined);
	if (children === undefined) return <p data-state="loading" />;
	return (
		<ul data-rows="children">
			{children.rows.map((child) =>
				child.presence.kind === "present" ? (
					<li key={child.workspace} data-row={child.workspace}>
						{Mark && <Mark row={child.presence} />}
						<span>{child.name}</span>
					</li>
				) : null,
			)}
		</ul>
	);
}
