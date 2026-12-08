// A row's sheet (target §20, "Workspace Settings": one rule for every row): tapping a row of a Settings face (a thing,
// a party of Share, an open invite link) opens its sheet, every action for that row in one place, its removal last in
// the danger colour with a muted line saying what it does. The head: the row's icon in a soft square, its name and
// one line (what it is and where); then the caller's rows (`rows.tsx`) and the note. On a phone a bottom sheet sized to
// its content under a drag handle (Back, a tap outside or a swipe down closes it), on a wide viewport a modal of the
// same content. It opens when it mounts and its owner's `onClose` runs once it ended (`useDialog`), so
// `{open && <RowSheet onClose={() => setOpen(false)} ...>}` is Back-correct; a sheet opened from inside it (a confirm,
// Move…) stacks on it.

import { Drawer, IconButton, Modal } from "@earendil-works/elanor-react";
import { CloseIcon, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactNode } from "react";
import { useDialog } from "./dialog.ts";
import { messages } from "./messages.ts";
import styles from "./row-sheet.module.css";

/** What a row's sheet shows (see the file's head); `close` hands its owner the sheet's own close. */
export type RowSheetProps = {
	readonly Icon: ComponentType;
	readonly title: string;
	readonly line: ReactNode;
	readonly onClose: () => void;
	/** The rows, given the sheet's close (an action that is done closes it). */
	readonly children: (close: () => void) => ReactNode;
	/** The muted line under the rows: what the removal does. */
	readonly note?: ReactNode;
	readonly data?: Readonly<Record<`data-${string}`, string>>;
};

/** The sheet (see the file's head). */
export function RowSheet({ Icon, title, line, onClose, children, note, data }: RowSheetProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	const close = () => sheet.close();
	const dismissed = (opened: boolean) => {
		if (!opened) close();
	};
	const content = (Title: ComponentType<{ readonly className?: string; readonly children: ReactNode }>) => (
		<>
			<div className={styles.head}>
				<span className={styles.icon}>
					<Icon />
				</span>
				<div className={styles.headText}>
					<Title className={styles.title}>{title}</Title>
					<span className={styles.line}>{line}</span>
				</div>
				{narrow ? null : (
					<IconButton aria-label={t("close")} data-sheet-close="" hierarchy="tertiary" onClick={close}>
						<CloseIcon />
					</IconButton>
				)}
			</div>
			<div className={styles.rows}>{children(close)}</div>
			{note === undefined ? null : <p className={styles.note}>{note}</p>}
		</>
	);
	if (narrow)
		return (
			<Drawer.Root onOpenChange={dismissed} open>
				<Drawer.Portal>
					<Drawer.Backdrop />
					<Drawer.Viewport>
						<Drawer.Popup className={styles.sheet} data-things-row-sheet="" {...data}>
							<span aria-hidden className={styles.handle} />
							{content(Drawer.Title)}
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
					<Modal.Popup className={styles.modal} data-things-row-sheet="" {...data}>
						{content(Modal.Title)}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}
