// The Terminals pane of a session's guest whose access to This device changes (`terminals-pane.tsx`,
// `terminal-view.tsx`, `terminal-session.ts`; the world `terminals-world.ts` as a guest): a view refused for want of
// access starts over once Read returns, watching the terminal live (the footer says so), and once Use returns, the
// person types into it; a watcher on a phone pans over a terminal larger than the pane, which keeps the program's size
// (no resize from a watcher). Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { address } from "../../../test/coding-area.ts";
import { noErrors, piece, screenShows, showing, terminalsWorld, typeLine } from "./terminals-world.ts";

/** The shown terminal's view, once it failed (its attach refused). */
const FAILED = `document.querySelector('[data-terminal-state="failed"]') !== null`;

describe("the Terminals pane of a person whose access changes", { skip: BROWSER_SKIP }, () => {
	it("the pane retries when Read returns", async () => {
		const w = await terminalsWorld(DESKTOP, { as: "guest" });
		try {
			await w.access("none");
			const terminal = await w.openAsOwner({ cols: 80, rows: 24 });
			await w.typeAsAgents(terminal, "echo seen-$((6*7))");
			await w.open(address(w.path, piece(terminal)));
			await w.page.browser.wait(FAILED);
			await w.access("read");
			await showing(w, terminal);
			await screenShows(w, "seen-42");
			await w.page.browser.wait(`document.querySelector("[data-terminals-watching]") !== null`);
			// Still watching: the program goes on, shown live.
			await w.typeAsAgents(terminal, "echo later-$((6*7))");
			await screenShows(w, "later-42");
			noErrors(w);
		} finally {
			await w.close();
		}
	});

	it("the pane clears a failure when Use returns", async () => {
		const w = await terminalsWorld(DESKTOP, { as: "guest" });
		try {
			await w.access("none");
			const terminal = await w.openAsOwner({ cols: 80, rows: 24 });
			await w.open(address(w.path, piece(terminal)));
			await w.page.browser.wait(FAILED);
			await w.access("use");
			await showing(w, terminal);
			await w.page.browser.wait(`document.querySelector("[data-terminal] [role='alert']") === null`);
			await typeLine(w, "echo typed-$((6*7))");
			await screenShows(w, "typed-42");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});

describe("a watcher's screen larger than the pane", { skip: BROWSER_SKIP }, () => {
	it("pans over the program's whole screen on a phone, the program keeping its size", async () => {
		const w = await terminalsWorld(PHONE, { as: "guest" });
		try {
			await w.access("read");
			const terminal = await w.openAsOwner({ cols: 160, rows: 46 });
			await w.open(address(w.path, piece(terminal)));
			await showing(w, terminal);
			await w.typeAsAgents(terminal, "printf '%150s\\n' EDGE; echo cols-$(tput cols)");
			await screenShows(w, "cols-160");
			const { page } = w;
			const area = `document.querySelector("[data-terminal-screen]").parentElement`;
			await page.browser.wait(`${area}.hasAttribute("data-pans") && ${area}.scrollWidth > ${area}.clientWidth`);
			// Where the printed EDGE is drawn, against the screen's box: right of it at first, inside once panned to the end.
			const edge = `(() => {
				const walk = document.createTreeWalker(document.querySelector("[data-terminal-screen]"), NodeFilter.SHOW_TEXT);
				let node = walk.nextNode();
				// The output's EDGE, not the command line's.
				while (node !== null && !(node.textContent.includes("EDGE") && !node.textContent.includes("printf"))) {
					node = walk.nextNode();
				}
				const range = document.createRange();
				range.setStart(node, node.textContent.lastIndexOf("EDGE"));
				range.setEnd(node, node.textContent.lastIndexOf("EDGE") + 4);
				const at = range.getBoundingClientRect();
				const box = ${area}.getBoundingClientRect();
				return at.right <= box.right + 1 && at.left >= box.left - 1;
			})()`;
			assert.equal(await page.browser.evaluate<boolean>(edge), false, "EDGE is out of sight before panning");
			await page.browser.evaluate(`${area}.scrollLeft = ${area}.scrollWidth`);
			await page.browser.wait(edge);
			// The watcher sent no size: the program still has its 160 columns.
			await w.typeAsAgents(terminal, "echo again-$(tput cols)");
			await screenShows(w, "again-160");
			noErrors(w);
		} finally {
			await w.close();
		}
	});
});
