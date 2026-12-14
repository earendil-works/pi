// The move probe (`move-dialog.test.ts`, `move-drop.test.ts`, `move-drag.test.ts`): the page's one slot, chosen by the
// address's `?probe=`: `dialog` (`MoveDialog` of workspace `ws=` of kind `kind=`, right below `w=`, opened on `to=`
// when given; what it moved to shown), `tree` (the workspaces right below `w=` as rows a workspace can be dragged from
// and dropped on, through `useWorkspaceDrag` and `useMoveDrop`, `w=` itself a drop target above them, with buttons
// dropping one row on another without a pointer). A move option for places (the places test plugin's) when
// `option=on` (`MoveOptions`): its line (`probeStep`), on at first, and its step's runs shown; its texts (its server's
// stored choices in a report). Test code: plain elements.

import { defineFacet, type KindName, Translations, type WorkspaceId } from "@earendil-works/p4/v1";
import { MoveDialog, moveOption, useMoveDrop, useWorkspace, useWorkspaceDrag } from "@earendil-works/p4/v1/web";
import { PageRoot, useRoute } from "@earendil-works/p4/v1/web/kit";
import { useState } from "react";
import { Place } from "../../../src/api/v1/testing/places/contract.ts";
import { messages } from "./messages.ts";
import { moveProbePlugin } from "./plugin.ts";

/** How often the probe's option's step ran (shown as `data-option-runs`). */
let runs = 0;

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, MoveProbe);
	self.contribute(Translations, messages.translations);
	moveOption(self, {
		kinds: [Place.name],
		offer: async ({ to }) =>
			new URLSearchParams(location.search).get("option") === "on"
				? {
						label: { namespace: moveProbePlugin.name, key: "probeStep", params: [] },
						byDefault: true,
						run: async () => {
							runs += 1;
							document.body.dataset.optionRuns = String(runs);
							document.body.dataset.optionTo = to;
						},
					}
				: undefined,
	});
});

/** The probe the address names. */
function MoveProbe() {
	useRoute();
	const query = new URLSearchParams(location.search);
	// The address is where the probe's ids come from: made here, once.
	const w = (query.get("w") ?? "") as WorkspaceId;
	switch (query.get("probe")) {
		case "dialog":
			return <Dialog query={query} w={w} />;
		case "tree":
			return <Tree w={w} />;
		default:
			return null;
	}
}

function Dialog({ query, w }: { readonly query: URLSearchParams; readonly w: WorkspaceId }) {
	const [moved, setMoved] = useState<string | undefined>(undefined);
	const [open, setOpen] = useState(true);
	const toId = query.get("to");
	const to = toId === null ? undefined : (toId as WorkspaceId);
	return (
		<main data-move-probe>
			<p data-moved>{moved ?? ""}</p>
			<p data-closed>{open ? "" : "closed"}</p>
			{open ? (
				<MoveDialog
					moving="workspace"
					kind={(query.get("kind") ?? Place.name) as KindName}
					onClose={() => setOpen(false)}
					onMoved={setMoved}
					parent={w}
					workspace={(query.get("ws") ?? "") as WorkspaceId}
					{...(to === undefined ? {} : { to })}
				/>
			) : null}
		</main>
	);
}

/** What the tree reads of its workspace: its info and the level below. */
const LEVEL = ["info", "children"] as const;

/** The workspaces right below `w` as drag sources and drop targets, and pointer-free drops. */
function Tree({ w }: { readonly w: WorkspaceId }) {
	const held = useWorkspace(w, LEVEL);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const children = held.kind === "ready" ? held.held.data.children : undefined;
	const moves = useMoveDrop();
	const drag = useWorkspaceDrag((item, target) => {
		// Told at once, before the drop's reads: a test sees the drop itself.
		document.body.dataset.dropped = target.workspace;
		moves.drop({ ...item, to: target.workspace, toName: target.name });
	});
	const rows = children?.rows ?? [];
	return (
		// What is dragged is an attribute, never text: a line appearing as a drag starts would move the rows under it.
		<main data-dragging={drag.dragging?.workspace ?? ""} data-move-probe>
			<p data-move-error>{moves.error ?? ""}</p>
			{info === undefined ? null : (
				<p
					data-level=""
					{...drag.target({
						workspace: w,
						kind: info.kind,
						name: info.name,
						path: [w],
						move: true,
					})}
				>
					{info.name}
				</p>
			)}
			<ul>
				{rows.map((row) => (
					<li key={row.workspace}>
						<span
							data-row={row.name}
							{...drag.source({
								parent: w,
								workspace: row.workspace,
								kind: row.kind,
								name: row.name,
							})}
							{...drag.target({
								workspace: row.workspace,
								kind: row.kind,
								name: row.name,
								path: [w, row.workspace],
								move: true,
							})}
						>
							{row.name}
						</span>
						{rows
							.filter((other) => other.workspace !== row.workspace)
							.map((other) => (
								<button
									data-drop={`${row.name}>${other.name}`}
									key={other.workspace}
									onClick={() =>
										moves.drop({
											parent: w,
											workspace: row.workspace,
											kind: row.kind,
											name: row.name,
											to: other.workspace,
											toName: other.name,
										})
									}
									type="button"
								>
									{`${row.name} onto ${other.name}`}
								</button>
							))}
					</li>
				))}
			</ul>
			{moves.view}
		</main>
	);
}
