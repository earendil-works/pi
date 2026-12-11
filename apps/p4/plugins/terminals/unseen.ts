// Which of a session's terminals changed while the pane showed another: new output from a running one, or its end. The
// pane marks them on its switcher so a hidden terminal isn't forgotten (the agent's dev server printing, a job ending).
// "Last looked" is the pane's memory alone, nothing stored: per terminal the server's time of its last change the pane
// saw while it was shown, or when the pane first saw it. Changes compare in server times; the page's clock only
// measures the grace after the person switched away, while the output they saw arrives (`outputAt` is published at
// most once a second, so the command just typed would otherwise mark the terminal left).

import type { EpochMs } from "@earendil-works/p4/v1";
import { useEffect, useRef } from "react";
import type { TerminalId } from "./contract.ts";
import type { TerminalRow, TerminalScreen } from "./own.ts";

/** What the pane saw of a terminal: its last change seen, and until when (page clock, ms) its changes count as seen. */
export type Looked = { readonly at: EpochMs; readonly until: number };

/** The terminals of `rows` but `shown` changed since the person last looked at them (see the file's head). */
export function useUnseen(
	rows: readonly TerminalRow[],
	screens: readonly TerminalScreen[] | undefined,
	shown: TerminalId | undefined,
): ReadonlySet<TerminalId> {
	// The pane's memory: read while it renders, written once the render is in (`noteLooked`).
	const looked = useRef(new Map<TerminalId, Looked>());
	useEffect(() => {
		if (screens !== undefined) noteLooked(looked.current, rows, screens, shown, performance.now());
	}, [rows, screens, shown]);
	return unseenOf(rows, screens, shown, looked.current, performance.now());
}

/**
 * The terminals of `rows` but `shown` whose last change is later than `looked` has them, past their grace at `now`;
 * one `looked` has not seen yet is not unseen (it is noted at its first sight).
 */
export function unseenOf(
	rows: readonly TerminalRow[],
	screens: readonly TerminalScreen[] | undefined,
	shown: TerminalId | undefined,
	looked: ReadonlyMap<TerminalId, Looked>,
	now: number,
): ReadonlySet<TerminalId> {
	const unseen = new Set<TerminalId>();
	for (const row of rows) {
		const seen = looked.get(row.terminal);
		if (row.terminal === shown || seen === undefined || now < seen.until) continue;
		const changed = changedAt(row, screens);
		if (changed !== undefined && changed > seen.at) unseen.add(row.terminal);
	}
	return unseen;
}

/** How long after the person switched away a terminal's changes still count as seen: the output they saw arriving. */
export const GRACE_MS = 2000;

/**
 * Notes in `looked` at `now` what the pane has seen: the shown terminal's last change (seen for `GRACE_MS` more), a
 * terminal within its grace, and a terminal seen for the first time at its last change then; a terminal no longer
 * listed is forgotten. A running terminal without its screen yet waits for it, so its output before the pane saw it
 * doesn't count as new.
 */
export function noteLooked(
	looked: Map<TerminalId, Looked>,
	rows: readonly TerminalRow[],
	screens: readonly TerminalScreen[],
	shown: TerminalId | undefined,
	now: number,
): void {
	const listed = new Set<TerminalId>();
	for (const row of rows) {
		listed.add(row.terminal);
		const changed = changedAt(row, screens);
		const seen = looked.get(row.terminal);
		if (changed === undefined) continue;
		if (row.terminal === shown) looked.set(row.terminal, { at: changed, until: now + GRACE_MS });
		else if (seen === undefined) looked.set(row.terminal, { at: changed, until: now });
		else if (now < seen.until) looked.set(row.terminal, { at: changed, until: seen.until });
	}
	for (const terminal of looked.keys()) if (!listed.has(terminal)) looked.delete(terminal);
}

/** When `row` last changed: its end once ended, else its program's last output (`undefined` without its screen). */
function changedAt(row: TerminalRow, screens: readonly TerminalScreen[] | undefined): EpochMs | undefined {
	if (row.run.kind === "ended") return row.run.at;
	return screens?.find((each) => each.terminal === row.terminal)?.outputAt;
}
