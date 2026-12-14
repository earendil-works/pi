// The move probe (`move-dialog.test.ts`, sessions' `follow-folder.test.ts`): the page's one slot, chosen by the
// address's `?probe=`: `dialog` (`MoveDialog` of workspace `ws=` of kind `kind=`, right below `w=`, opened on `to=`
// when given; what it moved to shown). A move option for places (the places test plugin's) when `option=on`
// (`MoveOptions`): its line (`probeStep`), on at first, and its step's runs shown; its texts (its server's stored
// choices in a report). Test code: plain elements.

import { defineFacet, type KindName, Translations, type WorkspaceId } from "@earendil-works/p4/v1";
import { MoveDialog, moveOption } from "@earendil-works/p4/v1/web";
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
	return query.get("probe") === "dialog" ? <Dialog query={query} w={w} /> : null;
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
