// "Open on its own" in the menu of every tab that shows a pad (`TabMenuActions`, `/v1/web/layout`): the pad's view over the
// whole main area instead of beside a session's chat.
import { OpenInFullIcon } from "@earendil-works/pi-roam/v1/web";
import type { TabMenuAction } from "@earendil-works/pi-roam/v1/web/layout";
import { PadKind, PadView } from "./contract.ts";
import { messages } from "./messages.ts";
import { padPlugin } from "./plugin.ts";

/** The item: a move to the pad the tab shows, in its own view. */
export const OPEN_ALONE: TabMenuAction = {
	id: padPlugin.id("open-alone"),
	title: messages.message("openAlone"),
	order: 50,
	icon: OpenInFullIcon,
	appliesTo: (tab) => tab.kind === "thing" && tab.thingKind === PadKind.name,
	run: async (tab, _ctx, links) => {
		if (tab.kind === "thing") links.open(tab.target, { kind: "view", view: PadView });
	},
};
