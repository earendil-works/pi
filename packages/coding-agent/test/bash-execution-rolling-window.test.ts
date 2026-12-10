/**
 * Rolling-window display for BashExecutionComponent (candidate 1).
 *
 * updateDisplay used to join the full output and run truncateTail on it for
 * every stdout chunk (O(n^2)); it now runs truncateTail on the last 2000
 * lines only and rebuilds at most once per frame. These tests pin the
 * observable behavior to the old path: the displayed lines must be
 * byte-identical to truncateTail applied to the full output, getOutput()
 * must still return the full text, and expanded mode must show the whole
 * truncated set.
 */
import { beforeAll, describe, expect, it } from "vitest";
import { DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES, truncateTail } from "../src/core/tools/truncate.ts";
import { BashExecutionComponent } from "../src/modes/interactive/components/bash-execution.ts";
import { initTheme } from "../src/modes/interactive/theme/theme.ts";
import { stripAnsi } from "../src/utils/ansi.ts";

/** Minimal TUI stub that only exposes terminal.columns */
function createTuiStub(columns: number): any {
	const state = { columns };
	return {
		terminal: {
			get columns() {
				return state.columns;
			},
			get rows() {
				return 24;
			},
		},
		// Loader calls ui.addInterval / ui.removeInterval
		addInterval: (_cb: () => void, _ms: number) => ({ dispose: () => {} }),
		removeInterval: () => {},
		requestRender: () => {},
	};
}

const WIDTH = 500;

/** Render expanded and return the output lines (ANSI stripped, header/status/borders removed). */
function expandedOutputLines(component: BashExecutionComponent, width: number = WIDTH): string[] {
	// Lines are padded to the render width with the output pad; trim them.
	const lines = component.render(width).map((line) => stripAnsi(line).trim());
	const headerIndex = lines.findIndex((line) => line.startsWith("$ "));
	expect(headerIndex).toBeGreaterThanOrEqual(0);
	// Output follows the header until the bottom border or the status line.
	const out: string[] = [];
	for (let i = headerIndex + 1; i < lines.length; i++) {
		const line = lines[i]!;
		if (line.includes("─") || line.includes("more lines") || line.includes("to collapse")) break;
		out.push(line);
	}
	// The output Text starts with a blank line from the leading "\n", and a
	// final newline renders as a trailing blank line; neither is a real line.
	while (out.length > 0 && out[0] === "") out.shift();
	while (out.length > 0 && out[out.length - 1] === "") out.pop();
	return out;
}

/** The old path's expected available lines: truncateTail over the full text. */
function expectedAvailableLines(fullText: string): string[] {
	const result = truncateTail(fullText, { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES });
	const lines = result.content ? result.content.split("\n") : [];
	// Same final-newline normalization as expandedOutputLines.
	while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
	return lines;
}

function feed(component: BashExecutionComponent, text: string, chunkSize: number): void {
	for (let i = 0; i < text.length; i += chunkSize) {
		component.appendOutput(text.slice(i, i + chunkSize));
	}
}

describe("BashExecutionComponent rolling window (candidate 1)", () => {
	beforeAll(() => {
		initTheme(undefined, false);
	});

	it("shows small output unchanged", () => {
		const component = new BashExecutionComponent("echo hi", createTuiStub(WIDTH));
		component.setExpanded(true);
		component.appendOutput("hello\nworld\n");
		component.setComplete(0, false);
		expect(expandedOutputLines(component)).toEqual(["hello", "world"]);
		expect(component.getOutput()).toBe("hello\nworld\n");
	});

	it("byte-identical display for >2000 lines (line-limit truncation)", () => {
		const lines = Array.from({ length: 3000 }, (_, i) => `line ${i} ${"x".repeat(90)}`);
		const fullText = `${lines.join("\n")}\n`;
		const component = new BashExecutionComponent("seq", createTuiStub(WIDTH));
		component.setExpanded(true);
		feed(component, fullText, 1024);
		component.setComplete(0, false);
		expect(expandedOutputLines(component)).toEqual(expectedAvailableLines(fullText));
		// getOutput still returns the full text, not the window.
		expect(component.getOutput()).toBe(fullText);
	});

	it("byte-identical display for >50KB with few lines (byte-limit truncation)", () => {
		const lines = Array.from({ length: 100 }, (_, i) => `line ${i} ${"y".repeat(1000)}`);
		const fullText = `${lines.join("\n")}\n`;
		const component = new BashExecutionComponent("big", createTuiStub(WIDTH));
		component.setExpanded(true);
		feed(component, fullText, 1024);
		component.setComplete(0, false);
		// Render wide enough that the ~1008-char lines do not wrap.
		expect(expandedOutputLines(component, 1200)).toEqual(expectedAvailableLines(fullText));
		expect(component.getOutput()).toBe(fullText);
	});

	/** Reconstruct one over-long rendered line: wrapped rows, padding stripped, joined. */
	function wrappedLineText(component: BashExecutionComponent): string {
		const lines = component.render(WIDTH).map((line) => stripAnsi(line).trimEnd());
		const headerIndex = lines.findIndex((line) => line.trimStart().startsWith("$ "));
		expect(headerIndex).toBeGreaterThanOrEqual(0);
		const rows: string[] = [];
		for (let i = headerIndex + 1; i < lines.length; i++) {
			const line = lines[i]!;
			if (
				line.includes("─") ||
				line.includes("more lines") ||
				line.includes("to collapse") ||
				line.includes("Output truncated")
			) {
				break;
			}
			rows.push(line.trim());
		}
		return rows.join("");
	}

	it("byte-identical display for a single over-long line (partial first line)", () => {
		const hugeLine = "z".repeat(60 * 1024);
		const fullText = `${hugeLine}\n`;
		const component = new BashExecutionComponent("huge", createTuiStub(WIDTH));
		component.setExpanded(true);
		component.appendOutput(fullText);
		component.setComplete(0, false);
		const expected = expectedAvailableLines(fullText);
		expect(expected).toHaveLength(1);
		expect(wrappedLineText(component)).toBe(expected[0]);
		expect(component.getOutput()).toBe(fullText);
	});

	it("byte-identical display when a huge line precedes blank lines (partial edge case)", () => {
		const hugeLine = "w".repeat(60 * 1024);
		const fullText = `${hugeLine}\n\n\n`;
		const component = new BashExecutionComponent("huge-blank", createTuiStub(WIDTH));
		component.setExpanded(true);
		component.appendOutput(fullText);
		component.setComplete(0, false);
		const expected = expectedAvailableLines(fullText);
		expect(wrappedLineText(component)).toBe(expected.join(""));
		expect(component.getOutput()).toBe(fullText);
	});

	it("handles multi-byte UTF-8 lines and chunk boundaries", () => {
		const lines = Array.from({ length: 100 }, (_, i) => `行 ${i} 你好世界`);
		const fullText = `${lines.join("\n")}\n`;
		// Same corpus fed as one chunk and as 1-char chunks must render identically.
		const one = new BashExecutionComponent("utf8", createTuiStub(WIDTH));
		one.setExpanded(true);
		one.appendOutput(fullText);
		one.setComplete(0, false);
		const oneLines = expandedOutputLines(one);

		const tiny = new BashExecutionComponent("utf8", createTuiStub(WIDTH));
		tiny.setExpanded(true);
		feed(tiny, fullText, 1);
		tiny.setComplete(0, false);
		expect(expandedOutputLines(tiny)).toEqual(oneLines);
		expect(tiny.getOutput()).toBe(fullText);
		expect(oneLines).toEqual(expectedAvailableLines(fullText));
	});

	it("collapsed preview shows the last 20 lines and the right hidden count", () => {
		const lines = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
		const fullText = `${lines.join("\n")}\n`;
		const component = new BashExecutionComponent("seq", createTuiStub(WIDTH));
		feed(component, fullText, 1024);
		component.setComplete(0, false);
		const rendered = component
			.render(WIDTH)
			.map((line) => stripAnsi(line))
			.join("\n");
		const expected = expectedAvailableLines(fullText);
		expect(expected).toHaveLength(2000);
		// Collapsed preview is the last 20 available lines.
		for (const line of expected.slice(-20)) {
			expect(rendered).toContain(line);
		}
		expect(rendered).toContain("... 1980 more lines (");
		// The first available line is hidden in collapsed mode.
		expect(rendered).not.toContain(expected[0]);
	});

	it("shows the truncation warning only when the full output exceeds the limits", () => {
		const small = new BashExecutionComponent("small", createTuiStub(WIDTH));
		small.appendOutput("hi\n");
		small.setComplete(0, false);
		expect(
			small
				.render(WIDTH)
				.map((line) => stripAnsi(line))
				.join("\n"),
		).not.toContain("Output truncated");

		const big = new BashExecutionComponent("big", createTuiStub(WIDTH));
		const lines = Array.from({ length: 3000 }, (_, i) => `line ${i}`);
		big.appendOutput(`${lines.join("\n")}\n`);
		big.setComplete(0, false);
		expect(
			big
				.render(WIDTH)
				.map((line) => stripAnsi(line))
				.join("\n"),
		).toContain("Output truncated");
	});

	it("appending 5000 x 1KB chunks without rendering stays fast (linear, not quadratic)", () => {
		const component = new BashExecutionComponent("yes", createTuiStub(WIDTH));
		const chunk = `${Array.from({ length: 10 }, (_, i) => `line ${i} ${"x".repeat(90)}`).join("\n")}\n`;
		const start = performance.now();
		for (let i = 0; i < 5000; i++) {
			component.appendOutput(chunk);
		}
		component.render(WIDTH);
		const elapsed = performance.now() - start;
		// The old per-chunk full rebuild took ~30s for this volume on this VM;
		// the rolling window plus once-per-frame rebuild finishes in well under 5s.
		expect(elapsed).toBeLessThan(5000);
		// Each chunk is ~980 bytes, so 5000 chunks are ~4.9MB of output.
		expect(component.getOutput().length).toBeGreaterThan(4 * 1024 * 1024);
	});
});
