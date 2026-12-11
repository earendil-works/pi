// A flood of the page's held references (test code, `plugins/things/test/`): a page hold that, on `held-flood.run`,
// takes `HELD_LINGER_CAP` workspaces nobody else holds and gives them back at once, so they linger and the cap releases
// every reference that lingered before them (a reference still in use is never released). `data-held-flood` on the
// document counts the floods done.

import { defineFacet, type WorkspaceId } from "@earendil-works/p4/v1";
import { pageHold, useWorkspace } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";
import { HELD_LINGER_CAP } from "../../../src/api/v1/web/held.ts";

export default defineFacet((_host, self) => {
	pageHold(self, Flood);
});

/** No workspaces held. */
const NONE: readonly string[] = [];

/** Holds a flood's workspaces for one commit at each `held-flood.run`. Renders nothing visible. */
function Flood() {
	const [ids, setIds] = useState(NONE);
	const [done, setDone] = useState(0);
	useEffect(() => {
		const run = () => setIds(Array.from({ length: HELD_LINGER_CAP }, () => crypto.randomUUID()));
		window.addEventListener("held-flood.run", run);
		return () => window.removeEventListener("held-flood.run", run);
	}, []);
	useEffect(() => {
		if (ids.length === 0) return;
		// Their holders took them in their own effects, which ran first: given back with the next commit, they linger.
		setIds(NONE);
		setDone((count) => count + 1);
	}, [ids]);
	// After the commit that gave them back: the cap released what lingered before them.
	useEffect(() => {
		document.documentElement.dataset.heldFlood = String(done);
	}, [done]);
	return ids.map((id) => <Held id={id} key={id} />);
}

/** One workspace held while it renders. */
function Held({ id }: { readonly id: string }) {
	useWorkspace(id as WorkspaceId);
	return null;
}
