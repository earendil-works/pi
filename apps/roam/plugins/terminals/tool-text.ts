// What the agents' terminal tools tell the model: each answer as short text (scripts get the same answer as a value),
// in the form the tools eval reads.

import type { Static } from "@earendil-works/pi-roam/v1";
import type { ToolRead, ToolWindow } from "./own.ts";
import type { ListAnswer } from "./tool-answers.ts";

/** One window as `list` answers it. */
export type ListedWindow = Static<typeof ListAnswer>["windows"][number];

/** A read's text: the window's state, what was left out, the output, and what still runs when the wait timed out. */
export function readText(read: ToolRead): string {
	const head = `window ${read.window} · ${stateText(read)}${read.screen ? " · full-screen program, its screen:" : ""}`;
	const lines = [head];
	if (read.skipped > 0) lines.push(`… ${read.skipped} characters left out before this`);
	if (read.output !== "") lines.push(read.output);
	if (read.waited === "timeout" && read.running) lines.push(`(the wait timed out; still ${stateText(read)})`);
	return lines.join("\n");
}

/** A capture's text: the window's state, then its screen. */
export function captureText(capture: ToolWindow & { readonly output: string }): string {
	return [`window ${capture.window} · ${stateText(capture)}`, capture.output].join("\n");
}

/** A list's text: a line per window, its number, name, folder, opener and state. */
export function listText(windows: readonly ListedWindow[]): string {
	if (windows.length === 0) return "No terminals.";
	return windows
		.map((window) => {
			const parts = [
				...(window.name === "" ? [] : [window.name]),
				window.location.folder,
				`opened by ${window.opener === "agent" ? "an agent" : "a person"}`,
				stateText(window),
			];
			return `${window.window}: ${parts.join(" · ")}`;
		})
		.join("\n");
}

/** A close's text. */
export function closeText(window: number): string {
	return `Closed window ${window}.`;
}

/** A window's state: the job in front of its shell, at the prompt, or ended with its exit code. */
function stateText(window: ToolWindow): string {
	if (window.running) {
		if (window.foreground !== undefined) return `running ${window.foreground}`;
		return window.foregroundUnknown
			? "running (this machine can't tell whether a program is in front)"
			: "at the prompt";
	}
	return window.exitCode === undefined ? "ended" : `ended with exit code ${window.exitCode}`;
}
