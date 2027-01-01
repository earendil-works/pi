// "Count one" in the menu of every tab that shows a tally (`TabMenuActions`, `/v1/web/layout`): an item that calls the
// plugin's own thing. An item's `run` is no component and gets no host, so a page hold (`TallyPageHost`), there for the
// page's life, keeps the page's.
import { forbidden, type Host, withTicks } from "@earendil-works/pi-roam/v1";
import { useHost } from "@earendil-works/pi-roam/v1/web";
import type { TabMenuAction } from "@earendil-works/pi-roam/v1/web/layout";
import { useLayoutEffect } from "react";
import { TallyKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { tallyPlugin } from "./plugin.ts";

/** The page's host while the hold below is mounted. */
let page: Host | undefined;

/** The page hold keeping it; draws nothing. */
export function TallyPageHost() {
	const host = useHost();
	useLayoutEffect(() => {
		page = host;
		return () => {
			page = undefined;
		};
	}, [host]);
	return null;
}

/** The item: adds one to the tally the tab shows, or says why not. */
export const COUNT_ONE: TabMenuAction = {
	id: tallyPlugin.id("count-one"),
	title: messages.message("countOne"),
	order: 50,
	appliesTo: (tab) => tab.kind === "thing" && tab.thingKind === TallyKind.name,
	run: async (tab, ctx) => {
		if (tab.kind !== "thing" || page === undefined) return;
		const { workspace, thing } = tab.target;
		const tally = await page.get(TallyKind.contract, { workspace, thing }, ctx);
		try {
			const write = withTicks(tally, "write");
			if (write === undefined)
				throw forbidden(`tally: no Count on ${thing}`, { message: messages.message("readOnly") });
			await write.add({ by: 1 }, ctx);
		} finally {
			tally.release();
		}
	},
};
