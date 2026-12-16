/**
 * Main-screen (regular mode) render benchmark.
 *
 * Measures wall time, allocation churn and retained heap of TuiMainScreen frames on a long
 * transcript, for the frames pi draws while a turn runs:
 * - loader: one status line changes per frame (the 80 ms working indicator)
 * - editor: one character appended to the editor per frame (typing)
 * - stream: the last message grows by a few words per frame (streaming answer)
 *
 * Allocation is estimated with the V8 sampling heap profiler including objects collected by
 * minor/major GC, i.e. it measures churn. Retained heap is heapUsed after a forced GC.
 *
 * Run from packages/tui: node --expose-gc test/main-screen-render-bench.ts [transcriptLines]
 */

import { Session } from "node:inspector/promises";
import { performance } from "node:perf_hooks";
import { Text } from "../src/components/text.ts";
import type { Terminal } from "../src/terminal.ts";
import { type Component, Container, CURSOR_MARKER } from "../src/tui.ts";
import { TuiMainScreen } from "../src/tui-main-screen.ts";

const COLUMNS = 100;
const ROWS = 40;
const TRANSCRIPT_LINES = Number(process.argv[2] ?? 50_000);
const WARMUP_FRAMES = 20;
const FRAMES = 200;
const SAMPLING_INTERVAL = 4096;

/** Terminal that discards output; keeps xterm parsing out of the measurement. */
class NullTerminal implements Terminal {
	bytesWritten = 0;
	start(_onInput: (data: string) => void, _onResize: () => void): void {}
	stop(): void {}
	async drainInput(): Promise<void> {}
	write(data: string): void {
		this.bytesWritten += data.length;
	}
	get columns(): number {
		return COLUMNS;
	}
	get rows(): number {
		return ROWS;
	}
	get kittyProtocolActive(): boolean {
		return false;
	}
	moveBy(_lines: number): void {}
	hideCursor(): void {}
	showCursor(): void {}
	clearLine(): void {}
	clearFromCursor(): void {}
	clearScreen(): void {}
	setTitle(_title: string): void {}
	setProgress(_active: boolean): void {}
	setProgramStatus(): void {}
}

/** Editor stand-in: caches lines per (text, width), re-renders when text changes. */
class EditorSim implements Component {
	private text = "";
	private cachedText?: string;
	private cachedLines?: string[];

	append(char: string): void {
		this.text += char;
	}

	invalidate(): void {
		this.cachedText = undefined;
		this.cachedLines = undefined;
	}

	render(width: number): string[] {
		if (this.cachedLines && this.cachedText === this.text) return this.cachedLines;
		const border = `\x1b[90m${"─".repeat(Math.max(1, width - 2))}\x1b[39m`;
		this.cachedText = this.text;
		this.cachedLines = [border, ` > ${this.text.slice(-(width - 10))}${CURSOR_MARKER}`, border];
		return this.cachedLines;
	}
}

function buildTranscript(): Container {
	const transcript = new Container();
	let lines = 0;
	for (let i = 0; lines < TRANSCRIPT_LINES; i++) {
		const text =
			i % 3 === 0
				? `\x1b[1m\x1b[36muser ${i}\x1b[39m\x1b[22m message with some \x1b[33mstyled\x1b[39m content`
				: `assistant ${i} reply: ${"plain response text with words and Привет мир → arrows ".repeat(4)}`;
		const child = new Text(text, 1, 0);
		transcript.addChild(child);
		lines += child.render(COLUMNS).length;
	}
	return transcript;
}

interface SamplingNode {
	selfSize: number;
	children: SamplingNode[];
}

function sumProfile(node: SamplingNode): number {
	let total = node.selfSize;
	for (const child of node.children) total += sumProfile(child);
	return total;
}

async function runScenario(
	name: string,
	session: Session,
	tui: TuiMainScreen,
	frame: (index: number) => void,
): Promise<void> {
	for (let i = 0; i < WARMUP_FRAMES; i++) {
		frame(i);
		tui.renderNow();
	}
	await session.post("HeapProfiler.startSampling", {
		samplingInterval: SAMPLING_INTERVAL,
		includeObjectsCollectedByMajorGC: true,
		includeObjectsCollectedByMinorGC: true,
	});
	const start = performance.now();
	for (let i = 0; i < FRAMES; i++) {
		frame(i);
		tui.renderNow();
	}
	const elapsedMs = performance.now() - start;
	const { profile } = await session.post("HeapProfiler.stopSampling");
	const allocated = sumProfile(profile.head as SamplingNode);
	globalThis.gc?.();
	const retainedMiB = process.memoryUsage().heapUsed / 1024 / 1024;
	console.log(
		`${name.padEnd(7)} ${(elapsedMs / FRAMES).toFixed(3).padStart(8)} ms/frame  ` +
			`${(allocated / FRAMES / 1024).toFixed(1).padStart(9)} KiB allocated/frame  ` +
			`${retainedMiB.toFixed(1).padStart(7)} MiB heap after GC`,
	);
}

async function main(): Promise<void> {
	const terminal = new NullTerminal();
	const tui = new TuiMainScreen(terminal, false, "/tmp/pi-tui-bench");
	const transcript = buildTranscript();
	const streaming = new Text("", 1, 0);
	const status = new Text("", 1, 0);
	const editor = new EditorSim();
	tui.addChild(transcript);
	tui.addChild(streaming);
	tui.addChild(status);
	tui.addChild(editor);
	tui.start();
	tui.renderNow();

	const session = new Session();
	session.connect();
	console.log(`viewport=${COLUMNS}x${ROWS} transcript=${tui.render(COLUMNS).length} lines frames=${FRAMES}`);
	const spinner = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];
	await runScenario("loader", session, tui, (i) => status.setText(`${spinner[i % spinner.length]} Working...`));
	await runScenario("editor", session, tui, (i) => editor.append(String.fromCharCode(97 + (i % 26))));
	let answer = "";
	await runScenario("stream", session, tui, (i) => {
		answer += `word${i} more text `;
		streaming.setText(answer);
	});
	session.disconnect();
	tui.stop();
}

await main();
