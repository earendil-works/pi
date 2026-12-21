// Workspaces' source on the page (`workspace-web.ts`): each place the person has a role in is labelled by its place
// name (the root by its word) with the path above it, the root left out, as its hint (none right below the root); a
// bare `@` lists every place but the composer's own, best by label, at most 20; a typed query lists only places it
// matches by a word, a prefix or a substring, never letters merely in order.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type KindName, Pi, type RolePlaceRow, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { FolderIcon } from "@earendil-works/pi-roam/v1/web";
import { matchingPlaces, type Place, placesOf } from "../workspace-web.ts";

const PI = ids.workspace("pi");
const PROJECT = ids.kind("pi.coding.project");

/** A place row `workspace` named `name` of `kind`, below the places `above` (Pi first). */
const row = (
	workspace: string,
	name: string,
	above: readonly (readonly [string, string])[],
	kind: KindName = PROJECT,
): RolePlaceRow => ({
	workspace: ids.workspace(workspace),
	kind,
	name,
	role: "editor",
	path: [...above, [workspace, name] as const].map(([id, step]) => ({ workspace: ids.workspace(id), name: step })),
});

/** The page's names: the root by its word. */
const names = { place: (kind: KindName, name: string) => (kind === Pi.name ? "Global" : name) };

/** A place as the source keeps it, `hint` none. */
const place = (workspace: string, label: string): Place => ({
	workspace: ids.workspace(workspace),
	label,
	hint: undefined,
	icon: FolderIcon,
});

describe("the places the person has a role in", () => {
	it("are labelled by their place name, the root by its word, hinted by the path above them without the root", () => {
		const rows = [
			row("pi", "Root", [], Pi.name),
			row("shop", "webshop", [["pi", "Root"]]),
			row("api", "api", [
				["pi", "Root"],
				["shop", "webshop"],
			]),
		];
		const places = placesOf(rows, names, () => FolderIcon);
		assert.deepEqual(
			places.map(({ workspace, label, hint }) => [workspace, label, hint]),
			[
				[PI, "Global", undefined],
				[ids.workspace("shop"), "webshop", undefined],
				[ids.workspace("api"), "api", "webshop"],
			],
		);
	});
});

describe("matching places", () => {
	const places = [place("pi", "Global"), place("shop", "webshop"), place("api", "api"), place("docs", "Docs")];

	it("lists every place but the composer's own for a bare @, best by label", () => {
		const items = matchingPlaces(places, "", ids.workspace("shop"));
		assert.deepEqual(
			items.map(({ label }) => label),
			["api", "Docs", "Global"],
		);
		assert.deepEqual(items[0]?.subject, { workspace: ids.workspace("api") });
	});

	it("lists a typed query's places by a word, a prefix or a substring, never letters merely in order", () => {
		const own: WorkspaceId = ids.workspace("elsewhere");
		assert.deepEqual(
			matchingPlaces(places, "shop", own).map(({ label }) => label),
			["webshop"],
		);
		assert.deepEqual(
			matchingPlaces(places, "wbs", own).map(({ label }) => label),
			[],
			"letters in order only",
		);
		assert.deepEqual(
			matchingPlaces(places, "glob", own).map(({ label }) => label),
			["Global"],
		);
	});

	it("reports at most 20", () => {
		const many = Array.from({ length: 30 }, (_, n) => place(`w${n}`, `place ${n}`));
		assert.equal(matchingPlaces(many, "", PI).length, 20);
	});
});
