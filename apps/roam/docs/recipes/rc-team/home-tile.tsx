// The teams' tile on Home, after Coding: it opens the teams' home app.
import { homePath, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { HomeTileProps, PixelGlyph } from "@earendil-works/pi-roam/v1/web/home";
import { useLayoutEffect } from "react";
import { TeamsHomeApp } from "./contract.ts";
import { messages } from "./messages.ts";

/** Two people on the brand's pixel grid: each cell its row, column and color. */
const PEOPLE: PixelGlyph = {
	columns: 5,
	cells: [
		[0, 1, "coral"],
		[0, 3, "blue"],
		[2, 0, "coral"],
		[2, 1, "coral"],
		[2, 3, "blue"],
		[2, 4, "blue"],
	],
};

/** Tells Home the tile before the page paints, and draws nothing itself (`onTile(null)`: no tile for this reader). */
export function TeamsTile({ onTile }: HomeTileProps) {
	const { t } = useMessages(messages);
	const title = t("home");
	useLayoutEffect(() => {
		onTile({ title, glyph: PEOPLE, path: homePath([], TeamsHomeApp) });
	}, [onTile, title]);
	return null;
}
