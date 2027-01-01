// The small sheets (target §20, "Workspace Settings"): `RowSheet` and `ConfirmSheet`, one frame for menus, row sheets
// and confirms.
// Each opens when it mounts and is its own history entry (`useDialog`), so `{open && <RowSheet ...>}` is Back-correct;
// a sheet opened from inside one (a confirm, Move…) stacks on it.
//
// While a `ConfirmSheet`'s act is out only its outcome closes it. Back can't wait (the history moved): the sheet ends
// and the act's context is aborted, so code after the call (a navigation) checks `ctx.abortSignal` and does nothing
// off-screen. The sheet gone with its owner (the act removed the thing its owner showed) aborts nothing.

import { Button, Drawer, IconButton, Modal } from "@earendil-works/elanor-react";
import { thingsMessages as messages, NAME_MAX, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { ArrowBackIcon, CloseIcon, useAction, useMessages, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeProvider,
	type ConfirmSheetProps,
	type RowSheetProps,
	useDialog,
	useOverlayCommandScope,
} from "@earendil-works/pi-roam/v1/web/kit";
import {
	type ComponentProps,
	type ComponentType,
	Fragment,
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

/**
 * The keyboard handling of a phone drawer with fields; none on Android (ERNDL-1987, until Base UI 1.10): the page resizes
 * with the keyboard there, which the provider misses, so it refocused a held field and closed its Paste menu.
 */
export const DrawerKeyboard = /Android/.test(navigator.userAgent) ? Fragment : Drawer.VirtualKeyboardProvider;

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
	const { sheet, open } = useDialog(onClose);
	if (!open) return null;
	return (
		<OpenSheet busy={busy} close={() => sheet.close()} data={data} focus={focus} kind={kind}>
			{children}
		</OpenSheet>
	);
}

/** An open small sheet, a modal command scope on its popup (target §21, "Commands and keys"). */
function OpenSheet({
	close,
	data,
	kind,
	focus,
	busy,
	children,
}: {
	readonly close: () => void;
	readonly data: Data | undefined;
	readonly focus: RefObject<HTMLInputElement | null> | undefined;
	readonly kind: "row" | "confirm";
	readonly busy: boolean;
	readonly children: (close: () => void, Title: FrameTitle, narrow: boolean) => ReactNode;
}) {
	const narrow = useNarrowViewport();
	const scope = useOverlayCommandScope();
	const dismissed = (opened: boolean) => {
		if (!opened && !busy) close();
	};
	if (narrow)
		return (
			<BottomDrawer onOpenChange={dismissed} initialFocus={focus} ref={scope.ref} {...data}>
				<CommandScopeProvider scope={scope}>{children(close, Drawer.Title, true)}</CommandScopeProvider>
			</BottomDrawer>
		);
	return (
		<Modal.Root onOpenChange={dismissed} open>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
				<Modal.Viewport>
					<Modal.Popup
						className={kind === "row" ? styles.modal : styles.confirmModal}
						initialFocus={focus}
						ref={scope.ref}
						{...data}
					>
						<CommandScopeProvider scope={scope}>{children(close, Modal.Title, false)}</CommandScopeProvider>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** A row menu or request supplies its own header and owns its sheet's history entry. */
export function BottomDrawer({
	onOpenChange,
	children,
	...popup
}: Pick<ComponentProps<typeof Drawer.Popup>, "ref" | "initialFocus"> &
	Data & {
		readonly onOpenChange: (open: boolean) => void;
		readonly children: ReactNode;
	}) {
	return (
		<Drawer.Root onOpenChange={onOpenChange} open>
			<DrawerKeyboard>
				<Drawer.Portal>
					<Drawer.Backdrop />
					<Drawer.Viewport className={styles.viewport}>
						<Drawer.Popup className={styles.sheet} {...popup}>
							<span aria-hidden className={styles.handle} data-things-drawer-handle="" />
							{children}
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</DrawerKeyboard>
		</Drawer.Root>
	);
}

/** A row's sheet (see the file's head; `/v1/web`'s `RowSheet` token draws this). */
export function RowSheetView({
	Icon,
	title,
	line,
	onClose,
	children,
	note,
	onRename,
	rename,
	back,
	data,
}: RowSheetProps) {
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
							{back === undefined ? (
								<span className={styles.icon}>
									<Icon />
								</span>
							) : (
								<span className={styles.back}>
									<IconButton
										aria-label={back.label}
										// The row that turned to this page went with its press: the focus stays in the sheet.
										autoFocus
										data-sheet-back=""
										density="default"
										hierarchy="tertiary"
										onClick={back.onChoose}
										title={back.label}
										{...back.data}
									>
										<ArrowBackIcon />
									</IconButton>
								</span>
							)}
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
										onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
											const { isComposing, keyCode } = event.nativeEvent;
											if (isComposing || keyCode === 229) return;
											// Blur is the single save path: disabling a focused field can itself blur it.
											if (event.key === "Enter") event.currentTarget.blur();
											if (event.key !== "Escape") return;
											// The field takes Escape (see `TitleInPlace`): it ends the edit, never also a dialog under it.
											event.stopPropagation();
											ended();
										}}
										value={editing}
									/>
								)}
								<span className={styles.line}>{line}</span>
							</div>
							{narrow ? null : (
								<IconButton
									aria-label={t("close")}
									data-sheet-close=""
									density="default"
									hierarchy="tertiary"
									onClick={close}
								>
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
	// unmount replayed), the sheet is not gone.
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
