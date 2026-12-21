// A pane's header (`PaneLayout`, `pane-splits.tsx`) on page stand-ins with the layout's real page facet on a desktop:
// one group, two panes each with a header holding state of its own (a filter's text); showing the other pane shows its
// own header, empty, never the first one's text (page audit round 2, files-layout P8: the headers sat unkeyed in one
// place, so the second pane's took the first one's state).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	applyPaneEdit,
	type PaneId,
	PaneLayout,
	type PaneNode,
	parsePaneTree,
} from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

/** One group of two tabs, p1 shown. */
const ONE_GROUP: PaneNode = parsePaneTree({ kind: "group", paneGroup: "g1", tabs: ["p1", "p2"], active: "p1" })!;

/** A header with a filter of its own: its text is the header's state. */
function Filter({ pane }: { readonly pane: string }) {
	const [text, setText] = useState("");
	return <input data-filter={pane} onChange={(event) => setText(event.target.value)} value={text} />;
}

/** A host of the two panes, each with its filter as its header. */
function Host() {
	const [tree, setTree] = useState<PaneNode>(ONE_GROUP);
	const [focused, setFocused] = useState("p1" as PaneId);
	const panes = (["p1", "p2"] as PaneId[]).map((pane) => ({
		pane,
		title: pane,
		closable: false,
		header: <Filter pane={pane} />,
		content: <p data-content={pane}>{pane}</p>,
	}));
	return (
		<PaneLayout
			focused={focused}
			onChange={(edit) => setTree((now) => applyPaneEdit(now, edit))}
			onClose={() => undefined}
			onFocus={(pane) => {
				setFocused(pane);
				setTree((now) => (now.kind === "group" ? { ...now, active: pane } : now));
			}}
			panes={panes}
			tree={tree}
		/>
	);
}

describe("a pane's header", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("is the shown pane's own: another pane's header starts afresh", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		page.render(<Host />);
		const filter = await waitFor(() => {
			const element = document.querySelector<HTMLInputElement>("[data-filter='p1']");
			assert.ok(element !== null);
			return element;
		});
		await page.user.type(filter, "abc");
		await waitFor(() => assert.equal(document.querySelector<HTMLInputElement>("[data-filter='p1']")?.value, "abc"));
		await page.user.click(document.querySelector("[data-pane-tab='p2'] [role='tab']")!);
		await waitFor(() => assert.ok(document.querySelector("[data-filter='p2']") !== null, "p2's header shows"));
		assert.equal(document.querySelector<HTMLInputElement>("[data-filter='p2']")?.value, "", "not p1's text");
		assert.deepEqual(page.errors, []);
	});
});
