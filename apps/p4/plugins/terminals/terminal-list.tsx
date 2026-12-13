// The desktop's list of the session's terminals on the pane's right edge, as an editor's terminal panel lists them,
// shown also with one terminal: its border a splitter (its width kept per browser, `list-width.ts`), New as a small
// icon row at its top (`new-terminal.tsx`), then each terminal as a quiet row of Elanor's tree (one level, compact,
// the shown one selected): its icon and name, a small marker while it has news (`terminal-mark.tsx`), an ended one
// muted with a stop mark, and its × on hover and on the selected row (kill; the busy confirm is the pane's; an ended
// one is removed). A row is a step to its terminal. `TerminalList` reads the titles and the markers of the screens
// (`pane-screens.ts`), rendering at each screen update; the list itself (`ListView`) and its rows are memo
// components: an update renders only the row whose name or marker it changed.

import { FileTree } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { type CSSProperties, memo, useMemo, useRef } from "react";
import type { TerminalId } from "./contract.ts";
import { useListWidth } from "./list-width.ts";
import { messages } from "./messages.ts";
import { NewButton } from "./new-terminal.tsx";
import type { TerminalRow } from "./own.ts";
import styles from "./pane.module.css";
import { PaneButton } from "./pane-button.tsx";
import type { PaneControls } from "./pane-controls.ts";
import { useTitles, useUnseen } from "./pane-screens.ts";
import { TerminalMarkIcon, UnseenMarker, useTerminalNames } from "./terminal-mark.tsx";

/** What the pane's terminal lists show: the session's terminals and the shown one. */
export type TerminalListProps = {
	readonly controls: PaneControls;
	readonly rows: readonly TerminalRow[];
	readonly shown: TerminalRow;
};

/** What a list draws besides its props: each terminal's name and the terminals with news. */
export type ListAnswers = {
	readonly names: ReadonlyMap<TerminalId, string>;
	readonly unseen: ReadonlySet<TerminalId>;
};

/** The list (see the file's head): its answers read from the screens, drawn by the memo `ListView`. */
export function TerminalList(props: TerminalListProps) {
	const names = useTerminalNames(props.rows, useTitles());
	const unseen = useUnseen(props.rows, props.shown.terminal);
	return <ListView {...props} names={names} unseen={unseen} />;
}

/** The list and its splitter (see the file's head). */
const ListView = memo(function ListView({ controls, rows, shown, names, unseen }: TerminalListProps & ListAnswers) {
	const { t } = useMessages(messages);
	const list = useRef<HTMLElement>(null);
	const width = useListWidth(list);
	// The tree's items, the same array while the rows are (Elanor's tree asks for a stable one).
	const items = useMemo(() => rows.map((row) => ({ id: row.terminal, name: String(row.number) })), [rows]);
	return (
		<>
			{/* biome-ignore lint/a11y/useSemanticElements: a focusable separator is the ARIA pattern for a splitter; <hr> takes no focus. */}
			<div
				aria-label={t("resizeList")}
				aria-orientation="vertical"
				aria-valuemin={0}
				aria-valuenow={width.measured}
				className={styles.splitter}
				data-terminals-splitter=""
				onKeyDown={width.onKeyDown}
				onPointerDown={width.onPointerDown}
				role="separator"
				tabIndex={0}
			/>
			<nav
				aria-label={t("terminals")}
				className={styles.list}
				data-terminals-list=""
				ref={list}
				// The width the person gave it, if any (its stylesheet clamps it to the pane).
				style={width.width === undefined ? undefined : ({ "--list-width": `${width.width}px` } as CSSProperties)}
			>
				<div className={styles.listHead}>
					<NewButton controls={controls} />
				</div>
				<FileTree.Root aria-label={t("terminals")} className={styles.rows} currentId={shown.terminal} items={items}>
					{({ node }) => {
						// The tree's nodes are the rows' own, by id.
						const row = rows.find((each) => each.terminal === node.id)!;
						return (
							<TerminalListRow
								controls={controls}
								name={names.get(row.terminal)!}
								row={row}
								unseen={unseen.has(row.terminal)}
							/>
						);
					}}
				</FileTree.Root>
			</nav>
		</>
	);
});

/** One terminal's row: its icon, its name, its marker, its ×. */
const TerminalListRow = memo(function TerminalListRow({
	controls,
	row,
	name,
	unseen,
}: {
	readonly controls: PaneControls;
	readonly row: TerminalRow;
	readonly name: string;
	readonly unseen: boolean;
}) {
	const { t } = useMessages(messages);
	return (
		<FileTree.Item
			{...PANE_OPENS}
			className={styles.row}
			data-terminals-ended={row.run.kind === "ended" ? "" : undefined}
			data-terminals-item={row.terminal}
			data-terminals-unseen={unseen ? "" : undefined}
			onClick={() => controls.show(row.terminal)}
		>
			<FileTree.ItemIcon className={styles.rowIcon}>
				<TerminalMarkIcon row={row} />
			</FileTree.ItemIcon>
			<FileTree.ItemLabel className={styles.rowLabel} title={name}>
				{name}
			</FileTree.ItemLabel>
			{unseen ? <UnseenMarker label={t("unseen")} /> : null}
			<span className={styles.rowClose}>
				<PaneButton
					data={{ "data-terminals-kill": row.terminal }}
					disabled={controls.pending}
					label={row.run.kind === "ended" ? t("remove", row.number) : t("kill", row.number)}
					onClick={(event) => {
						// A press on the × is not one on its row: the row doesn't show its terminal for it.
						event.stopPropagation();
						controls.kill(row);
					}}
					// A key on the × is not one on its row either: the tree doesn't move or open for it.
					onKeyDown={(event) => event.stopPropagation()}
				>
					<CloseIcon />
				</PaneButton>
			</span>
		</FileTree.Item>
	);
});
