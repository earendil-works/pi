// The hot-swap probe plugin's page facet: the map app (`roam-test-hot-swap.map`, unlisted). At home it draws the chrome's
// AppTiles, one link per listed app. At a target it draws as JSON in `[data-hot-swap-map]` what a person can open
// from its focus: the focus's view choices (Opens with's list, as the
// title bar's ⚙ reads it), and the side entries a session's "+" menu adds. The probe's tour reads it and
// visits each (`../tour.ts`).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { type AppProps, appView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { AppTiles } from "@earendil-works/pi-roam/v1/web/chrome";
import { useViewChoices } from "@earendil-works/pi-roam/v1/web/kit";
import { SessionParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { hotSwapPlugin } from "./plugin.ts";

/** The map app's id. */
const MAP = hotSwapPlugin.app("map");

/** The map's title, a catalog of its own (the app tiles never list it). */
const messages = hotSwapPlugin.messages({ en: { map: "Hot-swap map" } });

/** What the map draws: the focus's views and Settings, and the side entries a session's "+" menu adds. */
export type HotSwapMap = {
	readonly views: readonly string[];
	readonly settings: boolean;
	readonly sideEntries: readonly string[];
};

/** The app list at home, otherwise the map of the focus once its choices loaded. */
function MapView({ focus, path }: AppProps) {
	const choices = useViewChoices(focus ?? undefined, "page");
	const parts = useRegistry(SessionParts);
	if (path.length === 0)
		return (
			<div data-hot-swap-apps="">
				<AppTiles />
			</div>
		);
	if (choices === undefined || parts === undefined) return null;
	const map: HotSwapMap = {
		views: choices.flatMap((choice) => (choice.kind === "view" ? [choice.view] : [])),
		settings: choices.some((choice) => choice.kind === "settings"),
		sideEntries: parts.flatMap((part) => (part.slot === "side" && part.opens === "menu" ? [part.part] : [])),
	};
	return <pre data-hot-swap-map="">{JSON.stringify(map)}</pre>;
}

export default defineFacet((_host, self) => {
	appView(self, { id: MAP, title: messages.message("map"), icon: () => null, component: MapView, listed: false });
});
