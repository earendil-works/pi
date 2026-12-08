// The coding app's views over their fixtures (`fixtures/rail.ts`, `fixtures/settings.ts`), a page plugin for the
// views' page tests (`fixture-world.ts` copies the built-ins and puts it beside the coding plugin, so it reads the
// models and fixtures by path: they are the coding plugin's, not `/v1/web`'s): the page shows one view, as the coding
// app registered it, over one named state, chosen by the address's `?view=rail|settings` and `?fixture=<name>`, with no
// world behind it: `RailView` inside a sidebar-wide column, `SettingsSheet` as the app draws it over its main area. A
// fixture names the coding plugin's own rail sections and session rows' look by id and kind (its data carries no
// views): the page puts the registered ones in their place. What the views would call is recorded in `window.calls`
// (the act's name and its first argument). Test code: plain elements around the components.

import { defineFacet } from "@earendil-works/p4/v1";
import {
	CodingRailRows,
	CodingRailSections,
	PageRoot,
	RailView,
	SessionMark,
	SettingsSheet,
	useComponent,
	useRegistry,
	useRoute,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type RailFixture, railFixtures } from "../fixtures/rail.ts";
import { type SettingsFixture, settingsFixtures } from "../fixtures/settings.ts";
import { railModelOf } from "../rail-model.ts";
import { SessionMarks } from "../session-rows.tsx";
import { settingsModelOf } from "../settings-model.ts";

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
			) : view === "settings" && name in settingsFixtures ? (
				<Settings fixture={settingsFixtures[name as keyof typeof settingsFixtures]()} />
			) : (
				<p data-fixture-missing="">no such fixture</p>
			)}
		</div>
	);
}

/** `RailView` over a rail fixture, its calls recorded on the window. */
function Rail({ fixture }: { readonly fixture: RailFixture }) {
	(window as Recorded).calls = fixture.calls;
	const sections = useRegistry(CodingRailSections);
	const rows = useRegistry(CodingRailRows);
	const model = useMemo(() => {
		const { inputs } = fixture;
		return railModelOf({
			...inputs,
			sections: inputs.sections.map((one) => sections?.find((entry) => entry.id === one.id) ?? one),
			rows: new Map([...inputs.rows].map(([kind, row]) => [kind, rows?.get(kind) ?? row])),
		});
	}, [fixture, sections, rows]);
	// The mark the app's frame gives its rail.
	const Mark = useComponent(SessionMark);
	return (
		<SessionMarks.Provider value={Mark}>
			<aside style={{ inlineSize: "18rem", overflow: "auto" }}>
				<RailView model={model} />
			</aside>
		</SessionMarks.Provider>
	);
}

/** `SettingsSheet` over a settings fixture, its calls recorded on the window. */
function Settings({ fixture }: { readonly fixture: SettingsFixture }) {
	(window as Recorded).calls = fixture.calls;
	const model = useMemo(() => settingsModelOf(fixture.inputs), [fixture]);
	return <SettingsSheet model={model} />;
}
