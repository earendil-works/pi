// How the pane names and marks a terminal wherever it lists one (the desktop's list, a phone's switcher), quietly, as an
// editor's terminal panel does: its name (its program's title, else the name it was opened with, else "Terminal N";
// the number added only where names repeat, "zsh · 2"), a terminal icon (an ended one's a stop mark, its row muted),
// and a small marker while it has new output or ended since the person last looked (`unseen.ts`). A title is kept once
// seen, so an ended terminal keeps the name it had while it ran.

import { StopCircleIcon, TerminalIcon, useMessages } from "@earendil-works/p4/v1/web";
import { useRef } from "react";
import type { TerminalId } from "./contract.ts";
import { messages } from "./messages.ts";
import type { TerminalRow, TerminalScreen } from "./own.ts";
import styles from "./pane.module.css";

/** Each listed terminal's name (see the file's head), by id. */
export function useTerminalNames(
	rows: readonly TerminalRow[],
	screens: readonly TerminalScreen[] | undefined,
): ReadonlyMap<TerminalId, string> {
	const { t } = useMessages(messages);
	// The titles seen, by terminal: the pane's memory, never stored (a reload starts from the screens it gets).
	const titles = useRef(new Map<TerminalId, string>()).current;
	for (const screen of screens ?? []) if (screen.title !== "") titles.set(screen.terminal, screen.title);
	const base = rows.map((row) => row.name || (titles.get(row.terminal) ?? ""));
	const counts = new Map<string, number>();
	for (const name of base) counts.set(name, (counts.get(name) ?? 0) + 1);
	return new Map(
		rows.map((row, at) => {
			const name = base[at]!;
			if (name === "") return [row.terminal, t("untitled", row.number)];
			return [row.terminal, counts.get(name)! > 1 ? t("numbered", name, row.number) : name];
		}),
	);
}

/** A terminal's icon: the terminal's own while its program runs, a stop mark once it ended. */
export function TerminalMarkIcon({ row }: { readonly row: TerminalRow }) {
	return row.run.kind === "ended" ? <StopCircleIcon aria-hidden /> : <TerminalIcon aria-hidden />;
}

/**
 * The small marker of new output, or an end, since the person last looked: a terminal's (`label` its words for screen
 * readers), or on a phone's switcher another terminal's.
 */
export function UnseenMarker({ label }: { readonly label: string }) {
	return <span aria-label={label} className={styles.unseen} data-terminals-unseen-mark="" role="img" />;
}
