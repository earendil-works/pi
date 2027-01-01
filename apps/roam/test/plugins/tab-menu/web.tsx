// A plugin's items in a tab's own menu (test code), contributed out of their order: `install` on every tab, which records
// the tab it ran for (`window.tabMenuRuns`) and, once the menu closed, opens a sheet of the plugin's own from a page hold
// (`data-test-install`: what it shows), as a real install would; `refuse` on things, which refuses in words; `slow` on
// side entries, which waits for `window.tabMenuGo` (given words: it then refuses in them).

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { DownloadIcon, pageHold, SheetFrame, useSheet } from "@earendil-works/pi-roam/v1/web";
import { TabMenuActions, type TabShows } from "@earendil-works/pi-roam/v1/web/layout";
import { useEffect, useState } from "react";
import { tabMenuPlugin } from "./plugin.ts";

declare global {
	interface Window {
		/** The tabs `install` ran for, oldest first. */
		tabMenuRuns?: TabShows[];
		/** Lets a waiting `slow` go on; with words, it refuses in them. */
		tabMenuGo?: (refusal?: string) => void;
	}
}

const messages = tabMenuPlugin.messages({
	en: { install: "Install as app", refuse: "Refuse", slow: "Slow" },
});

/** The event that opens the plugin's sheet. */
const INSTALL = "roam-test-tab-menu.install";

export default defineFacet((_host, self) => {
	self.contribute(TabMenuActions, [
		{
			id: tabMenuPlugin.id("install"),
			title: messages.message("install"),
			order: 20,
			icon: DownloadIcon,
			run: async (tab) => {
				window.tabMenuRuns = [...(window.tabMenuRuns ?? []), tab];
				setTimeout(() => window.dispatchEvent(new CustomEvent(INSTALL, { cancelable: true, detail: tab })));
			},
		},
		{
			id: tabMenuPlugin.id("refuse"),
			title: messages.message("refuse"),
			order: 10,
			appliesTo: (tab) => tab.kind === "thing",
			run: async () => {
				throw new Error("This one can't be installed.");
			},
		},
		{
			id: tabMenuPlugin.id("slow"),
			title: messages.message("slow"),
			order: 30,
			appliesTo: (tab) => tab.kind === "part",
			run: () =>
				new Promise((done, refuse) => {
					window.tabMenuGo = (refusal) => (refusal === undefined ? done() : refuse(new Error(refusal)));
				}),
		},
	]);
	pageHold(self, InstallSheet);
	self.contribute(Translations, messages.translations);
});

/** The plugin's own sheet, over whatever the page shows. */
function InstallSheet() {
	const sheet = useSheet();
	const [tab, setTab] = useState<TabShows>();
	useEffect(() => {
		const open = (event: Event) => {
			// A component page with the chrome in it renders each page hold twice: the first takes the event.
			if (event.defaultPrevented) return;
			event.preventDefault();
			setTab((event as CustomEvent<TabShows>).detail);
			sheet.open("install");
		};
		window.addEventListener(INSTALL, open);
		return () => window.removeEventListener(INSTALL, open);
	}, [sheet]);
	if (tab === undefined || !sheet.isOpen("install")) return null;
	return (
		<SheetFrame onClose={() => sheet.close()} title="Install">
			<p data-test-install={tab.target === undefined ? "" : JSON.stringify(tab.target)}>install</p>
		</SheetFrame>
	);
}
