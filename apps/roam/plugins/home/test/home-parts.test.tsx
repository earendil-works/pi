// The other plugins' tiles on Home (`useHomeTiles`, `home-parts.tsx`) in a page, three plugins contributing a `tile`
// part each through `homePart`: every part telling a tile gets one, in plugin order, a part telling none is left out,
// and a part's tile follows what it tells. A component test: it is what the hook answers from the registry on one page.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { useLayoutEffect, useState } from "react";
import { type HomeTileProps, homePart, type PixelGlyph } from "../contract.web.ts";
import { useHomeTiles } from "../home-parts.tsx";

const DOT: PixelGlyph = { columns: 1, cells: [[0, 0, "blue"]] };

/** A part telling the tile `title`, always. */
function telling(title: string) {
	return function Tells({ onTile }: HomeTileProps) {
		useLayoutEffect(() => onTile({ title, glyph: DOT, path: `/${title}` }), [onTile, title]);
		return null;
	};
}

/** A part telling no tile until its button is pressed. */
function Later({ onTile }: HomeTileProps) {
	const [shown, setShown] = useState(false);
	useLayoutEffect(() => onTile(shown ? { title: "b", glyph: DOT, path: "/b" } : null), [onTile, shown]);
	return (
		<button data-later="" onClick={() => setShown(true)} type="button">
			Show
		</button>
	);
}

/** The tiles' titles, in their order, after the parts' components. */
function Tiles() {
	const { tiles, ways } = useHomeTiles();
	return (
		<>
			{ways}
			<output data-tiles="">{tiles.map(({ part, tile }) => `${part}:${tile.title}`).join(" ")}</output>
		</>
	);
}

describe("the other plugins' tiles", () => {
	it("are every part's that tells one, in plugin order", async () => {
		const page = await componentPage({
			// Home's web facet serves the registry.
			builtIns: ["home"],
			facets: [
				{
					name: "acme-a",
					facet: defineFacet((_host, self) =>
						homePart(self, { slot: "tile", part: "acme-a.tile", component: telling("a") }),
					),
				},
				{
					name: "acme-b",
					facet: defineFacet((_host, self) =>
						homePart(self, { slot: "tile", part: "acme-b.tile", component: Later }),
					),
				},
				{
					name: "acme-c",
					facet: defineFacet((_host, self) =>
						homePart(self, { slot: "tile", part: "acme-c.tile", component: telling("c") }),
					),
				},
			],
		});
		page.render(<Tiles />);
		const told = () => document.querySelector("[data-tiles]")?.textContent;
		await waitFor(() => assert.equal(told(), "acme-a.tile:a acme-c.tile:c"));
		document.querySelector<HTMLButtonElement>("[data-later]")?.click();
		await waitFor(() => assert.equal(told(), "acme-a.tile:a acme-b.tile:b acme-c.tile:c"));
	});
});
