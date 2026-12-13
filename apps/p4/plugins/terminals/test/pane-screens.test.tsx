// The Terminals pane's screens as its parts read them, on page stand-ins (`pane-screens.ts`): the titles seen are kept
// for the listed terminals only (an ended one keeps its name, a removed one is forgotten), the same map while none
// changed.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type EpochMs } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import type { TerminalId } from "../contract.ts";
import type { TerminalRow, TerminalScreen } from "../own.ts";
import { PaneScreensProvider, useTitles } from "../pane-screens.ts";

const pi = ids.workspace("pi");

/** Terminal `terminal`, running or ended. */
const row = (terminal: string, ended = false): TerminalRow => ({
	terminal: terminal as TerminalId,
	number: 1,
	name: "",
	location: { machine: "m1" as MachineId, folder: "/home/anna" as never },
	opener: { kind: "server" },
	openedAt: 1000 as EpochMs,
	run: ended ? { kind: "ended", at: 2000 as EpochMs, exitCode: 0 } : { kind: "running" },
});

/** Terminal `terminal`'s screen with title `title`. */
const screen = (terminal: string, title: string): TerminalScreen => ({
	terminal: terminal as TerminalId,
	title,
	cols: 80,
	rows: 24,
	reachable: true,
	outputAt: 2000 as EpochMs,
});

/** Each title seen, `terminal=title`, and how many maps the reader got. */
let maps: ReadonlyMap<TerminalId, string>[] = [];

function Titles() {
	const titles = useTitles();
	if (maps.at(-1) !== titles) maps.push(titles);
	return <output data-titles="">{[...titles].map(([terminal, title]) => `${terminal}=${title}`).join(" ")}</output>;
}

/** The provider over `screens` and `rows`, its reader below. */
const Pane = ({ screens, rows }: { readonly screens: TerminalScreen[]; readonly rows: TerminalRow[] }) => (
	<PaneScreensProvider rows={rows} screens={screens}>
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
	it("keeps an ended terminal's title, forgets a removed one's, one map while none changed", async () => {
		const rows = [row("a"), row("b")];
		page.render(<Pane rows={rows} screens={[screen("a", "vim"), screen("b", "node")]} />);
		await waitFor(() => assert.equal(shown(), "a=vim b=node"));
		// b ends: its screen goes, its name stays.
		const ended = [row("a"), row("b", true)];
		page.render(<Pane rows={ended} screens={[screen("a", "vim")]} />);
		await new Promise((turn) => setTimeout(turn, 30));
		assert.equal(shown(), "a=vim b=node");
		assert.equal(maps.length, 1, "the same map");
		// b is removed: forgotten.
		page.render(<Pane rows={[row("a")]} screens={[screen("a", "vim")]} />);
		await waitFor(() => assert.equal(shown(), "a=vim"));
		assert.deepEqual([...maps.at(-1)!.keys()], ["a"]);
		assert.deepEqual(page.errors, []);
	});
});
