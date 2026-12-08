// The small sheets (target §20, "Workspace Settings": one rule for every row; D967's one frame for menus, row sheets and
// confirms): on a phone a bottom sheet sized to its content under a drag handle (Back, a tap outside or a swipe down
// closes it), on a wide viewport a small modal of the same content. Each opens when it mounts and is its own history
// entry (`useDialog`), so `{open && <RowSheet onClose={() => setOpen(false)} ...>}` is Back-correct; a sheet opened
// from inside one (a confirm, Move…) stacks on it.
// - `RowSheet`: a row's sheet. Tapping a row of a Settings face (a thing, a party of Share, an open invite link) opens
//   it, every action for that row in one place, its removal last in the danger colour with a muted line saying what it
//   does. The head: the row's icon in a soft square, its name and one line (what it is and where); with `onRename`, the
//   name renamed in place when its rows call `rename()` (Enter or leaving it saves, Escape cancels, a refusal under it).
// - `ConfirmSheet`: a question before an act: its title, what happens, optional rows (a `CheckRow`), Cancel at the
//   start and the act at the end (the danger colour when it takes something away), a refusal above them.

import { Button, Drawer, IconButton, Modal } from "@earendil-works/elanor-react";
import type { Context } from "@earendil-works/p4/v1";
import { CloseIcon, useAction, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { type ComponentType, type KeyboardEvent, type ReactNode, useState } from "react";
import { ActionError } from "./action-error.tsx";
import { useDialog } from "./dialog.ts";
import { messages } from "./messages.ts";
import { page } from "./page-messages.ts";
import styles from "./row-sheet.module.css";

/** Test and probe hooks a sheet carries. */
type Data = Readonly<Record<`data-${string}`, string>>;

/** A frame's title part: Elanor's drawer's or modal's. */
type FrameTitle = ComponentType<{ readonly className?: string; readonly children: ReactNode }>;

/**
 * The small frame (see the file's head): `children` get the sheet's close and the frame's title part; `onClose` runs
 * once the sheet ended.
 */
function SmallSheet({
	onClose,
	data,
	kind,
	children,
}: {
	readonly onClose: () => void;
	readonly data: Data | undefined;
	/** A row's sheet or a question: the modal's width on a wide viewport. */
	readonly kind: "row" | "confirm";
	readonly children: (close: () => void, Title: FrameTitle, narrow: boolean) => ReactNode;
}) {
	const narrow = useNarrowViewport();
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	const close = () => sheet.close();
	const dismissed = (opened: boolean) => {
		if (!opened) close();
	};
	if (narrow)
		return (
			<Drawer.Root onOpenChange={dismissed} open>
				<Drawer.Portal>
					<Drawer.Backdrop />
					<Drawer.Viewport>
						<Drawer.Popup className={styles.sheet} {...data}>
							<span aria-hidden className={styles.handle} />
							{children(close, Drawer.Title, true)}
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
		);
	return (
		<Modal.Root onOpenChange={dismissed} open>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup className={kind === "row" ? styles.modal : styles.confirmModal} {...data}>
						{children(close, Modal.Title, false)}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** What a row's rows get: the sheet's close, and the start of renaming its name in place (with `onRename`). */
export type RowSheetControls = { readonly close: () => void; readonly rename: () => void };

/** What a row's sheet shows (see the file's head). */
export type RowSheetProps = {
	readonly Icon: ComponentType;
	readonly title: string;
	readonly line: ReactNode;
	readonly onClose: () => void;
	/** The rows, given the sheet's controls (an action that is done closes it). */
	readonly children: (controls: RowSheetControls) => ReactNode;
	/** The muted line under the rows: what the removal does. */
	readonly note?: ReactNode;
	/** Renames the row's thing: the head's name becomes a field in place when the rows call `rename()`. */
	readonly onRename?: (name: string, ctx: Context) => Promise<unknown>;
	readonly data?: Data;
};

/** A row's sheet (see the file's head). */
export function RowSheet({ Icon, title, line, onClose, children, note, onRename, data }: RowSheetProps) {
	const { t } = useMessages(messages);
	// The name being typed; `undefined` while the title shows.
	const [editing, setEditing] = useState<string | undefined>(undefined);
	const action = useAction();
	const save = () => {
		const next = editing?.trim() ?? "";
		if (onRename === undefined || next === "" || next === title) return setEditing(undefined);
		action.run(async (ctx) => {
			await onRename(next, ctx);
			setEditing(undefined);
		});
	};
	return (
		<SmallSheet data={{ "data-things-row-sheet": "", ...data }} kind="row" onClose={onClose}>
			{(close, Title, narrow) => (
				<>
					<div className={styles.head}>
						<span className={styles.icon}>
							<Icon />
						</span>
						<div className={styles.headText}>
							{editing === undefined ? (
								<Title className={styles.title}>{title}</Title>
							) : (
								<input
									aria-label={title}
									autoComplete="off"
									// biome-ignore lint/a11y/noAutofocus: the Rename row asked to type the name now.
									autoFocus
									className={styles.titleInput}
									data-things-row-rename=""
									disabled={action.pending}
									onBlur={save}
									onChange={(event) => setEditing(event.currentTarget.value)}
									onKeyDown={(event: KeyboardEvent) => {
										if (event.key === "Enter") save();
										if (event.key === "Escape") setEditing(undefined);
									}}
									value={editing}
								/>
							)}
							<span className={styles.line}>{line}</span>
						</div>
						{narrow ? null : (
							<IconButton aria-label={t("close")} data-sheet-close="" hierarchy="tertiary" onClick={close}>
								<CloseIcon />
							</IconButton>
						)}
					</div>
					<ActionError text={action.error} />
					<div className={styles.rows}>{children({ close, rename: () => setEditing(title) })}</div>
					{note === undefined ? null : <p className={styles.note}>{note}</p>}
				</>
			)}
		</SmallSheet>
	);
}

/** A question before an act (see the file's head). */
export function ConfirmSheet({
	title,
	text,
	act,
	danger = true,
	onConfirm,
	onClose,
	children,
	data,
}: {
	readonly title: string;
	readonly text: ReactNode;
	/** The act's button: "Delete", "Revoke", "Make private". */
	readonly act: string;
	/** The act takes something away: the danger colour. */
	readonly danger?: boolean;
	/** Runs the act; done, the question closes (and its owner, through `onClose`, whatever it closes with it). */
	readonly onConfirm: (ctx: Context) => Promise<unknown>;
	readonly onClose: () => void;
	/** Rows between the text and the buttons (a `CheckRow`). */
	readonly children?: ReactNode;
	readonly data?: Data;
}) {
	const { t } = useMessages(page);
	const action = useAction();
	return (
		<SmallSheet data={{ "data-things-confirm": "", ...data }} kind="confirm" onClose={onClose}>
			{(close, Title) => (
				<div className={styles.confirm}>
					<Title className={styles.title}>{title}</Title>
					<p className={styles.text}>{text}</p>
					{children}
					<ActionError text={action.error} />
					<div className={styles.buttons}>
						<Button data-things-confirm-cancel="" hierarchy="secondary" onClick={close}>
							{t("cancel")}
						</Button>
						<Button
							data-things-confirm-go=""
							disabled={action.pending}
							onClick={() =>
								action.run(async (ctx) => {
									await onConfirm(ctx);
									close();
								})
							}
							semantic={danger ? "negative" : undefined}
						>
							{act}
						</Button>
					</div>
				</div>
			)}
		</SmallSheet>
	);
}
