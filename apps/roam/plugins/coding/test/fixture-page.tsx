// The coding app's rail over its fixtures (`fixtures/rail.ts`), a page plugin for the
// views' page tests (`fixture-world.ts` copies the built-ins and puts it beside the coding plugin, so it reads the
// models and fixtures by path: they are the coding plugin's, not `/v1/web`'s): the page shows one view, as the coding
// app registered it, over one named state, chosen by the address's `?view=rail` and `?fixture=<name>`, with no
// world behind it: `RailView` inside a sidebar-wide column. A
// fixture names the coding plugin's own rail sections and session rows' look by id and kind (its data carries no
// views): the page puts the registered ones in their place. What the views would call is recorded in `window.calls`
// (the act's name and its first argument). The fixture's level source answers its levels, so nothing is held. Test
// code: plain elements around the components.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot, useRoute } from "@earendil-works/pi-roam/v1/web/kit";
import { useMemo, useState } from "react";
import { CodingRailRows, CodingRailSections, RailView } from "../contract.web.ts";
import { type RailFixture, railFixtures } from "../fixtures/rail.ts";
import { RailPinsProvider, type ShownPins } from "../rail-data.tsx";
import { railMenusOf, railModelOf } from "../rail-model.ts";

export default defineFacet((_host, self) => {
	self.contribute(PageRoot, FixturePage);
});

/** The page's window with the calls the views made. */
type Recorded = Window & { calls?: unknown[] };

/** The view and fixture the address names. */
function FixturePage() {
	// Read again on each move of the address.
	useRoute();
	const query = new URLSearchParams(location.search);
	const view = query.get("view");
	const name = query.get("fixture") ?? "";
	return (
		<div data-fixture-page={`${view}:${name}`} style={{ display: "flex", blockSize: "100dvh" }}>
			{view === "rail" && name in railFixtures ? (
				<Rail fixture={railFixtures[name as keyof typeof railFixtures]()} />
			) : (
				<p data-fixture-missing="">no such fixture</p>
			)}
		</div>
	);
}

/** `RailView` over a rail fixture, its calls recorded on the window. */
function Rail({ fixture }: { readonly fixture: RailFixture }) {
	(window as Recorded).calls = fixture.calls;
	const [pins, setPins] = useState<ShownPins>();
	const sections = useRegistry(CodingRailSections);
	const rows = useRegistry(CodingRailRows);
	const model = useMemo(() => {
		const { inputs } = fixture;
		const registered = {
			...inputs,
			sections: inputs.sections.map((one) => sections?.find((entry) => entry.part === one.part) ?? one),
			rows: new Map([...inputs.rows].map(([kind, row]) => [kind, rows?.get(kind) ?? row])),
		};
		return railModelOf({ ...registered, menus: railMenusOf(registered) });
	}, [fixture, sections, rows]);
	return (
		<aside data-coding-rail-scroll="" style={{ inlineSize: "18rem", overflow: "auto" }}>
			<RailPinsProvider source={fixture.inputs.source} shown={pins} report={setPins}>
				<RailView model={model} />
			</RailPinsProvider>
		</aside>
	);
}
