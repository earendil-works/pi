// The teams' tile tells Home its title and the address of the teams' home app, and draws nothing.
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { homePath } from "@earendil-works/pi-roam/v1/web";
import type { HomeTile } from "@earendil-works/pi-roam/v1/web/home";
import { waitFor } from "@testing-library/dom";
import { TeamsHomeApp } from "../contract.ts";
import { TeamsTile } from "../home-tile.tsx";

it("tells Home its tile, which opens the teams' home app", async () => {
	const page = await componentPage({});
	const told: (HomeTile | null)[] = [];
	page.render(
		<div data-tile-part="">
			<TeamsTile onTile={(tile) => told.push(tile)} />
		</div>,
	);
	await waitFor(() => assert.equal(told.at(-1)?.title, "Teams"));
	assert.equal(told.at(-1)?.path, homePath([], TeamsHomeApp));
	assert.equal(document.querySelector("[data-tile-part]")?.childElementCount, 0);
});
