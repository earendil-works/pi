// What the terminal tools tell the model (`tool-text.ts`): a read is the window and its state (never "at the prompt"
// where the machine can't tell), what was left out, the output, and on a timed-out wait what still runs; a full-screen program's screen says so; a capture is the state and
// the screen; a list a line per window (or "No terminals."); a close says which window closed.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/pi-roam/v1/environments";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { TerminalId } from "../contract.ts";
import { captureText, closeText, listText, readText } from "../tool-text.ts";

/** A terminal's id in a test (the plugin's own brand, minted here for the test). */
const TERMINAL = "t1" as TerminalId;

const AT_PROMPT = { window: 1, terminal: TERMINAL, running: true, output: "", screen: false, skipped: 0 };

describe("a read's text", () => {
	it("is the window and its state, then the output", () => {
		assert.equal(
			readText({ ...AT_PROMPT, output: "$ ls\nREADME.md", waited: "quiet" }),
			"window 1 · at the prompt\n$ ls\nREADME.md",
		);
	});

	it("says what was left out, and what still runs when its wait timed out", () => {
		assert.equal(
			readText({ ...AT_PROMPT, foreground: "npm", output: "tick 82", skipped: 1200, waited: "timeout" }),
			"window 1 · running npm\n… 1200 characters left out before this\ntick 82\n(the wait timed out; still running npm)",
		);
	});

	it("never says a shell whose machine can't tell what is in front of it is at its prompt", () => {
		assert.equal(
			readText({ ...AT_PROMPT, foregroundUnknown: true, output: "C:\\>", waited: "quiet" }),
			"window 1 · running (this machine can't tell whether a program is in front)\nC:\\>",
		);
	});

	it("says a full-screen program's screen is one, and an ended shell's exit code", () => {
		assert.equal(
			readText({ ...AT_PROMPT, foreground: "vim", screen: true, output: "~\n~" }),
			"window 1 · running vim · full-screen program, its screen:\n~\n~",
		);
		assert.equal(
			readText({ ...AT_PROMPT, running: false, exitCode: 2, waited: "exit" }),
			"window 1 · ended with exit code 2",
		);
	});
});

describe("the other answers' texts", () => {
	it("are a capture's state and screen, a list's lines and a close's window", () => {
		assert.equal(
			captureText({ window: 2, terminal: TERMINAL, running: false, output: "done" }),
			"window 2 · ended\ndone",
		);
		assert.equal(listText([]), "No terminals.");
		const location = { machine: ids.thing("m1", MachineV1), folder: ids.folder("/home/anna/webshop") };
		assert.equal(
			listText([
				{ window: 1, terminal: TERMINAL, name: "dev", location, opener: "agent", running: true, foreground: "npm" },
				{ window: 2, terminal: TERMINAL, name: "", location, opener: "person", running: true },
			]),
			"1: dev · /home/anna/webshop · opened by an agent · running npm\n" +
				"2: /home/anna/webshop · opened by a person · at the prompt",
		);
		assert.equal(closeText(3), "Closed window 3.");
	});
});
