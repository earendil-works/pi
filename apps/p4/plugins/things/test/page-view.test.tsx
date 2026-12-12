// The page host's rendering (`page-view.tsx`) on page stand-ins: a piece correction (the app's route reading none of
// its piece, so its start replaces it) changes the address only from the page decided for it (`current`); a page only
// still drawn while the next address loads (`current={false}`) leaves the address as it is, whatever asks. In a
// browser, the kept page while a real move waits: `test/drawn-page.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { appView, FolderIcon, PageView, usePageView } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { useEffect, useRef } from "react";

const pi = ids.workspace("pi");

/** The address the page starts at; moves to it (the page keying its entry) change nothing. */
const START = `/w/${pi}/-/bad?app=p4-piece-probe.app`;

/** An app whose piece is one segment, `ok`, or none: anything else is no piece of its. */
const probe = plugin("p4-piece-probe");
const messages = probe.messages({ en: { app: "Piece" } });
const APP = "p4-piece-probe.app";
const pieceWeb = defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		app: probe.app("app"),
		title: messages.message("app"),
		Icon: FolderIcon,
		View: () => <p data-piece-app="" />,
		route: {
			parse: (piece) =>
				piece.length === 0 || (piece.length === 1 && piece[0] === "ok")
					? { value: piece[0], inner: [] }
					: undefined,
			format: (value) => (value === undefined ? [] : [value]),
		},
	});
});

/** The page as a frame draws it, `current` as given; after it, a mark its effect sets once the page's effects ran. */
function Frame({ current }: { readonly current: boolean }) {
	return (
		<>
			<PageView current={current} page={usePageView()} />
			<Settled />
		</>
	);
}

/** Marks the document once its effect ran: a sibling after the page, so the page's own effects ran before it. */
function Settled() {
	const done = useRef(false);
	useEffect(() => {
		if (!done.current && document.querySelector("[data-piece-app]") !== null) {
			done.current = true;
			document.documentElement.dataset.settled = "";
		}
	});
	return null;
}

/** A page stand-in at Pi in the probe app, its piece one the app can't read. */
function opened(): Promise<PageStandIns> {
	return pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["things"],
			facets: [{ name: "p4-piece-probe", facet: pieceWeb }],
			address: START,
		},
		context,
	);
}

describe("a piece's correction", () => {
	let page: PageStandIns | undefined;
	afterEach(async () => {
		delete document.documentElement.dataset.settled;
		await page?.close(context);
	});

	it("replaces the address from the page decided for it", async () => {
		page = await opened();
		page.render(<Frame current={true} />);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.moves.filter((move) => move.to !== START),
				[{ kind: "replace", to: `/w/${pi}?app=${APP}` }],
				"the start, in place",
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("leaves the address alone from a page only still drawn", async () => {
		page = await opened();
		page.render(<Frame current={false} />);
		await waitFor(() => assert.ok(document.documentElement.dataset.settled !== undefined));
		assert.deepEqual(
			page.log.moves.filter((move) => move.to !== START),
			[],
			"no replace of the next address's entry",
		);
		assert.deepEqual(page.errors, []);
	});
});
