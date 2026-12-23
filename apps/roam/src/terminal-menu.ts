// A choice on a terminal with the keys of pi.dev's installer, which `pi-roam login` follows: up and down (or k and
// j) move, Enter picks, Esc or Ctrl-C leaves, as does the input's end. Once picked, only the question and the pick stay.
// Nothing is set on the terminal but its raw mode, which Node takes back however the process ends.

import { emitKeypressEvents, type Key } from "node:readline";
import type { ReadStream } from "node:tty";

const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const CYAN = "\x1b[36m";
const RESET = "\x1b[0m";

/** Where the keys come from: the terminal's input, as far as the menu uses it. */
export type MenuInput = Pick<ReadStream, "setRawMode" | "resume" | "pause" | "on" | "off"> & NodeJS.ReadableStream;

/** Where the menu draws: the terminal's output, as far as the menu uses it. */
export type MenuOutput = { readonly columns: number; write(text: string): unknown };

/** The index of the option the person picks among `options`, asked as `question`; `undefined` when they leave. */
export function terminalMenu(
	question: string,
	options: readonly string[],
	input: MenuInput,
	output: MenuOutput,
): Promise<number | undefined> {
	// A line that wrapped would take two rows, and the redraw count one.
	// A terminal may report no width at first (a container's).
	const width = output.columns || 80;
	const cut = (text: string) => text.slice(0, Math.max(1, width - 3));
	let at = 0;
	const rows = () => [
		...options.map((option, i) => (i === at ? `${CYAN}❯${RESET} ${BOLD}${cut(option)}${RESET}` : `  ${cut(option)}`)),
		`${DIM}${cut("↑/↓ move · Enter choose · Esc cancel")}${RESET}`,
	];
	const draw = (lines: readonly string[]) => output.write(`${lines.join("\n")}\n`);
	const erase = () => output.write(`\x1b[${options.length + 1}A\r\x1b[J`);
	return new Promise((resolve) => {
		const end = (picked: number | undefined) => {
			input.off("keypress", press);
			input.off("end", leave);
			input.setRawMode(false);
			input.pause();
			erase();
			if (picked !== undefined) draw([`${CYAN}❯${RESET} ${cut(options[picked]!)}`]);
			resolve(picked);
		};
		const leave = () => end(undefined);
		const move = (by: number) => {
			at = Math.min(options.length - 1, Math.max(0, at + by));
			erase();
			draw(rows());
		};
		const press = (_text: string | undefined, key: Key) => {
			if (key.name === "escape" || (key.ctrl === true && key.name === "c")) leave();
			else if (key.name === "return" || key.name === "enter") end(at);
			else if (key.name === "up" || key.name === "k") move(-1);
			else if (key.name === "down" || key.name === "j") move(1);
		};
		emitKeypressEvents(input);
		input.on("keypress", press);
		input.on("end", leave);
		input.setRawMode(true);
		input.resume();
		draw([question, ...rows()]);
	});
}
