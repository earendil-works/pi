// The Terminals pane's screens as its parts read them, on page stand-ins (`pane-screens.ts`): the titles are the
// screens' (the server keeps an ended terminal's screen until its row goes), the same map while none changed, and a
// terminal whose screen went is forgotten.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { TerminalId } from "../contract.ts";
import type { TerminalScreen } from "../own.ts";
import { PaneScreensProvider, useTitles } from "../pane-screens.ts";

const pi = ids.workspace("pi");

/** Terminal `terminal`'s screen with title `title`. */
const screen = (terminal: string, title: string, output = 2000): TerminalScreen => ({
	terminal: terminal as TerminalId,
	title,
	reachable: true,
	outputAt: output as EpochMs,
});

/** Each title seen, `terminal=title`, and how many maps the reader got. */
let maps: ReadonlyMap<TerminalId, string>[] = [];

function Titles() {
	const titles = useTitles();
	if (maps.at(-1) !== titles) maps.push(titles);
	return <output data-titles="">{[...titles].map(([terminal, title]) => `${terminal}=${title}`).join(" ")}</output>;
}

/** The provider over `screens`, its reader below. */
const Pane = ({ screens }: { readonly screens: TerminalScreen[] }) => (
	<PaneScreensProvider screens={screens}>
		<Titles />
	</PaneScreensProvider>
);

const shown = () => document.querySelector("[data-titles]")?.textContent;

describe("the Terminals pane's titles", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		maps = [];
		page = await pageStandIns({ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" } }, context);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit: titles were written into a shared memory in render and kept for every terminal ever seen.
	it("draws the screens' titles, one map while none changed, forgetting a terminal whose screen went", async () => {
		page.render(<Pane screens={[screen("a", "vim"), screen("b", "node")]} />);
		await waitFor(() => assert.equal(shown(), "a=vim b=node"));
		// Only output: the same map.
		page.render(<Pane screens={[screen("a", "vim", 3000), screen("b", "node", 3000)]} />);
		await new Promise((turn) => setTimeout(turn, 30));
		assert.equal(maps.length, 1, "the same map");
		// b's screen is gone (its row removed): forgotten.
		page.render(<Pane screens={[screen("a", "vim")]} />);
		await waitFor(() => assert.equal(shown(), "a=vim"));
		assert.deepEqual([...maps.at(-1)!.keys()], ["a"]);
		assert.deepEqual(page.errors, []);
	});
});
