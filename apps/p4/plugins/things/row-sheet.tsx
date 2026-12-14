// The small sheets (target §20, "Workspace Settings": one rule for every row; one frame for menus, row sheets and
// confirms): on a phone a bottom sheet sized to its content under a drag handle (Back, a tap outside or a swipe down
// closes it), on a wide viewport a small modal of the same content. Each opens when it mounts and is its own history
// entry (`useDialog`), so `{open && <RowSheet onClose={() => setOpen(false)} ...>}` is Back-correct; a sheet opened
// from inside one (a confirm, Move…) stacks on it.
// - `RowSheet`: a row's sheet. Tapping a row of a Settings face (a thing, a party of Share, an open invite link) opens
//   it, every action for that row in one place, its removal last in the danger colour with a muted line saying what it
//   does. The head: the row's icon in a soft square, its name and one line (what it is and where); with `onRename`,
//   the name renamed in place when its rows call `rename()` (Enter or leaving it saves, Escape cancels, a refusal
//   under it). Rename-only (`rename: "only"`, a desktop menu's Rename): it opens with the name a focused field and
//   closes once the edit is saved or cancelled.
// - `ConfirmSheet`: a question before an act: its title, what happens, optional rows (a `CheckRow`), Cancel at the
//   start and the act at the end (the danger colour when it takes something away), a refusal above them. While the act
//   is out only its outcome closes it: Cancel, a tap outside, Escape and a swipe wait. Back can't wait (the history
//   moved): the sheet ends, and the act's context is aborted, so the act's call stops being waited for and code after
//   it (a navigation) checks `ctx.abortSignal` and does nothing off-screen. The sheet gone with its owner (the act
//   removed the thing its owner showed) aborts nothing.

import { Button, Drawer, IconButton, Modal } from "@earendil-works/elanor-react";
import { thingsMessages as messages, NAME_MAX, withAbortSignal } from "@earendil-works/p4/v1";
import { CloseIcon, useAction, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { type ConfirmSheetProps, type RowSheetProps, useDialog } from "@earendil-works/p4/v1/web/kit";
import {
	type ComponentType,
	type KeyboardEvent,
	type ReactNode,
	type RefObject,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { ErrorLine } from "./error-line.tsx";
import { page } from "./page-messages.ts";
import styles from "./row-sheet.module.css";

/** Test and probe hooks a sheet carries. */
export type Data = Readonly<Record<`data-${string}`, string>>;

/** A frame's title part: Elanor's drawer's or modal's. */
export type FrameTitle = ComponentType<{ readonly className?: string; readonly children: ReactNode }>;

/**
 * The small frame (see the file's head): `children` get the sheet's close and the frame's title part; `onClose` runs
 * once the sheet ended. A row's pick on a phone (`PickRow`) opens its values in it too.
 */
export function SmallSheet({
	onClose,
	data,
	kind,
	focus,
	busy = false,
	children,
}: {
	readonly onClose: () => void;
	readonly data: Data | undefined;
	/** What takes the focus when it opens (a rename-only sheet's field); none: the frame's own first. */
	readonly focus?: RefObject<HTMLInputElement | null>;
	/** A row's sheet or a question: the modal's width on a wide viewport. */
	readonly kind: "row" | "confirm";
	/** An act is out: a tap outside, Escape and a swipe don't close it (Back still does). */
	readonly busy?: boolean;
	readonly children: (close: () => void, Title: FrameTitle, narrow: boolean) => ReactNode;
}) {
	const narrow = useNarrowViewport();
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	const close = () => sheet.close();
	const dismissed = (opened: boolean) => {
		if (!opened && !busy) close();
	};
	if (narrow)
		return (
			<Drawer.Root onOpenChange={dismissed} open>
				<Drawer.Portal>
					<Drawer.Backdrop />
					<Drawer.Viewport>
						<Drawer.Popup className={styles.sheet} initialFocus={focus} {...data}>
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
					<Modal.Popup
						className={kind === "row" ? styles.modal : styles.confirmModal}
						initialFocus={focus}
						{...data}
					>
						{children(close, Modal.Title, false)}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** A row's sheet (see the file's head; `/v1/web`'s `RowSheet` token draws this). */
export function RowSheetView({ Icon, title, line, onClose, children, note, onRename, rename, data }: RowSheetProps) {
	const { t } = useMessages(messages);
	// The name being typed; `undefined` while the title shows (a rename-only sheet opens with it typed).
	const [editing, setEditing] = useState<string | undefined>(rename === "only" ? title : undefined);
	const action = useAction();
	const field = useRef<HTMLInputElement>(null);
	return (
		<SmallSheet
			data={{ "data-things-row-sheet": "", ...data }}
			focus={rename === "only" ? field : undefined}
			kind="row"
			onClose={onClose}
		>
			{(close, Title, narrow) => {
				// The edit ended: a rename-only sheet is done with it.
				const ended = () => (rename === "only" ? close() : setEditing(undefined));
				const save = () => {
					const next = editing?.trim() ?? "";
					if (onRename === undefined || next === "" || next === title) return ended();
					action.run(async (ctx) => {
						await onRename(next, ctx);
						ended();
					});
				};
				return (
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
										ref={field}
										disabled={action.pending}
										maxLength={NAME_MAX}
										onBlur={save}
										onChange={(event) => setEditing(event.currentTarget.value)}
										onKeyDown={(event: KeyboardEvent) => {
											if (event.key === "Enter") save();
											if (event.key === "Escape") ended();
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
						<ErrorLine text={action.error} />
						<div className={styles.rows}>{children({ close, rename: () => setEditing(title) })}</div>
						{note === undefined ? null : <p className={styles.note}>{note}</p>}
					</>
				);
			}}
		</SmallSheet>
	);
}

/** A question before an act (see the file's head): behind the token `ConfirmSheet` of `/v1/web`. */
export function ConfirmSheet({
	title,
	text,
	act,
	danger = true,
	onConfirm,
	onClose,
	children,
	data,
}: ConfirmSheetProps) {
	const { t } = useMessages(page);
	const action = useAction();
	// The act's own abort: the sheet ended under it while still shown (Back), so nothing after its call acts off-screen.
	// The sheet gone with its owner (the act removed what the owner shows) is no Back: the act goes on to its end (a
	// Delete's move to the place's Settings).
	const running = useRef<AbortController | undefined>(undefined);
	const gone = useRef(false);
	// A layout effect's cleanup runs before the sheet's release at the unmount, which ends the sheet; mounted again (an
	// unmount replayed), the sheet is no longer gone.
	useLayoutEffect(() => {
		gone.current = false;
		return () => {
			gone.current = true;
		};
	}, []);
	const ended = () => {
		if (!gone.current) running.current?.abort();
		onClose();
	};
	const go = (close: () => void) => {
		const abort = new AbortController();
		running.current = abort;
		action.run(async (ctx) => {
			await onConfirm(withAbortSignal(abort.signal, ctx));
			close();
		});
	};
	return (
		<SmallSheet busy={action.pending} data={{ "data-things-confirm": "", ...data }} kind="confirm" onClose={ended}>
			{(close, Title) => (
				<div className={styles.confirm}>
					<Title className={styles.title}>{title}</Title>
					<p className={styles.text}>{text}</p>
					{children}
					<ErrorLine text={action.error} />
					<div className={styles.buttons}>
						<Button data-things-confirm-cancel="" disabled={action.pending} hierarchy="secondary" onClick={close}>
							{t("cancel")}
						</Button>
						<Button
							data-things-confirm-go=""
							disabled={action.pending}
							onClick={() => go(close)}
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
