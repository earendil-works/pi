// Which hidden terminals changed since the person last looked (`unseen.ts`): a terminal is seen at its first sight and
// while shown, and its output arriving just after the person switched away still counts as seen; a hidden one with
// later output, or one that ended, is unseen; the shown one never is; one without its screen yet waits for it; a
// terminal no longer listed is forgotten.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { EpochMs } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import type { TerminalId } from "../contract.ts";
import type { TerminalRow, TerminalScreen } from "../own.ts";
import { GRACE_MS, type Looked, noteLooked, unseenOf } from "../unseen.ts";

const at = (ms: number) => ms as EpochMs;
const id = (name: string) => name as TerminalId;
/** The page's clock when the pane noted, and past every grace. */
const NOW = 1000;
const LATER = NOW + GRACE_MS;
const LOCATION: Location = { machine: "m" as MachineId, folder: "/tmp" as Location["folder"] };

/** A terminal's row, running unless `ended` gives when it ended. */
function row(terminal: string, ended?: number): TerminalRow {
	return {
		terminal: id(terminal),
		number: 1,
		name: "",
		location: LOCATION,
		opener: { kind: "person", person: "p" } as TerminalRow["opener"],
		openedAt: at(1),
		run: ended === undefined ? { kind: "running" } : { kind: "ended", at: at(ended), exitCode: 0 },
	};
}

/** A running terminal's screen, its program last printing at `outputAt`. */
function screen(terminal: string, outputAt: number): TerminalScreen {
	return { terminal: id(terminal), title: "", cols: 80, rows: 24, reachable: true, outputAt: at(outputAt) };
}

describe("what the person hasn't seen", () => {
	it("sees every terminal at its first sight: nothing is unseen when the pane opens", () => {
		const looked = new Map<TerminalId, Looked>();
		const rows = [row("a"), row("b"), row("c", 50)];
		const screens = [screen("a", 10), screen("b", 20)];
		noteLooked(looked, rows, screens, id("a"), NOW);
		assert.deepEqual([...unseenOf(rows, screens, id("a"), looked, LATER)], []);
	});

	it("marks a hidden terminal that printed since, and one that ended since; never the shown one", () => {
		const looked = new Map<TerminalId, Looked>();
		const rows = [row("a"), row("b"), row("c")];
		noteLooked(looked, rows, [screen("a", 10), screen("b", 20), screen("c", 30)], id("a"), NOW);
		const later = [row("a"), row("b"), row("c", 40)];
		const screens = [screen("a", 99), screen("b", 21)];
		assert.deepEqual([...unseenOf(later, screens, id("a"), looked, LATER)].sort(), [id("b"), id("c")]);
	});

	it("sees a terminal once it was shown: switching away leaves it seen until it prints again", () => {
		const looked = new Map<TerminalId, Looked>();
		const rows = [row("a"), row("b")];
		noteLooked(looked, rows, [screen("a", 10), screen("b", 20)], id("a"), NOW);
		noteLooked(looked, rows, [screen("a", 10), screen("b", 25)], id("b"), NOW);
		assert.deepEqual([...unseenOf(rows, [screen("a", 10), screen("b", 25)], id("a"), looked, LATER)], []);
		assert.deepEqual([...unseenOf(rows, [screen("a", 10), screen("b", 26)], id("a"), looked, LATER)], [id("b")]);
	});

	it("waits for a running terminal's screen before it counts it seen", () => {
		const looked = new Map<TerminalId, Looked>();
		const rows = [row("a"), row("b")];
		noteLooked(looked, rows, [screen("a", 10)], id("a"), NOW);
		const screens = [screen("a", 10), screen("b", 500)];
		assert.deepEqual([...unseenOf(rows, screens, id("a"), looked, LATER)], [], "its output before the first sight");
		noteLooked(looked, rows, screens, id("a"), NOW);
		assert.deepEqual([...unseenOf(rows, [screen("a", 10), screen("b", 501)], id("a"), looked, LATER)], [id("b")]);
	});

	it("counts output arriving within the grace after switching away as seen, and output after it as new", () => {
		const looked = new Map<TerminalId, Looked>();
		const rows = [row("a"), row("b")];
		noteLooked(looked, rows, [screen("a", 10), screen("b", 20)], id("a"), NOW);
		const late = [screen("a", 11), screen("b", 20)];
		assert.deepEqual([...unseenOf(rows, late, id("b"), looked, NOW + 500)], [], "the typed command's echo");
		noteLooked(looked, rows, late, id("b"), NOW + 500);
		const after = [screen("a", 12), screen("b", 20)];
		assert.deepEqual([...unseenOf(rows, after, id("b"), looked, LATER)], [id("a")]);
	});

	it("forgets a terminal no longer listed", () => {
		const looked = new Map<TerminalId, Looked>();
		noteLooked(looked, [row("a"), row("b")], [screen("a", 10), screen("b", 20)], id("a"), NOW);
		noteLooked(looked, [row("a")], [screen("a", 10)], id("a"), NOW);
		assert.deepEqual([...looked.keys()], [id("a")]);
	});
});
