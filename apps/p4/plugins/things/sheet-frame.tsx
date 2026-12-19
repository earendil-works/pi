// The things plugin's `SheetFrame` (`/v1/web`'s token): the frame every sheet and dialog of the page draws in.
// Elanor's `Modal` from 48rem of the viewport. On phones the request browser uses the row menu's bottom drawer
// and other frames fill the available height.
// The frame never closes itself: each dismissal calls `onClose`, the owner's `sheet.close()`, so Back and the close
// button are one path.

import { Drawer, Heading, IconButton, Modal, Stack } from "@earendil-works/elanor-react";
import { thingsMessages as messages } from "@earendil-works/p4/v1";
import { CloseIcon, useMessageText, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { CommandScopeProvider, type SheetFrameProps, useOverlayCommandScope } from "@earendil-works/p4/v1/web/kit";
import {
	type ComponentProps,
	type ComponentType,
	createContext,
	type ReactElement,
	type ReactNode,
	useContext,
	useEffect,
	useLayoutEffect,
	useRef,
} from "react";
import type { SettingsDetailSheet } from "./contract.web.ts";
import { BottomDrawer } from "./row-sheet.tsx";
import styles from "./sheet-frame.module.css";

/** The icon or Back button before this frame's title. Nested pickers keep their own titles. */
export const SheetTitleIcon = createContext<ReactNode>(null);

type BrowserProps = SheetFrameProps & { readonly navigation?: ReactNode };

/** The request stays in the page command scope beside its list. Only the phone drawer is modal. */
export function RequestFrame(props: BrowserProps) {
	return useNarrowViewport() ? <FramedSheet {...props} bottomDrawer /> : <RequestPane {...props} />;
}

/** The close action that a Settings detail places in its own header. */
export const SettingsDrawerClose = createContext<ReactNode>(null);

/** Settings details use the short drawer and a single heading above their controls. */
export function SettingsDetailFrame({ heading, title, onClose, children }: ComponentProps<typeof SettingsDetailSheet>) {
	const text = useMessageText();
	const scope = useOverlayCommandScope();
	const close = (
		<Drawer.Close
			render={
				<IconButton
					aria-label={text(messages.message("close"))}
					className={styles.detailClose}
					data-sheet-close=""
					hierarchy="tertiary"
				/>
			}
		>
			<CloseIcon />
		</Drawer.Close>
	);
	return (
		<BottomDrawer
			onOpenChange={(open) => {
				if (!open) onClose();
			}}
			data-sheet-frame="drawer"
			ref={scope.ref}
		>
			{heading === "content" ? (
				<Drawer.Title className={styles.accessibleTitle}>{title}</Drawer.Title>
			) : (
				<Stack align="center" className={styles.detailHeader} direction="row" gap="auto">
					<Drawer.Title>{title}</Drawer.Title>
					{close}
				</Stack>
			)}
			<div className={styles.detailBody}>
				<CommandScopeProvider scope={scope}>
					<SheetTitleIcon.Provider value={null}>
						<SettingsDrawerClose.Provider value={heading === "content" ? close : null}>
							{children}
						</SettingsDrawerClose.Provider>
					</SheetTitleIcon.Provider>
				</CommandScopeProvider>
			</div>
		</BottomDrawer>
	);
}

function RequestPane({ title, navigation, onClose, children }: BrowserProps) {
	const text = useMessageText();
	const close = useRef<HTMLButtonElement>(null);
	const pane = useRef<HTMLDivElement>(null);
	useLayoutEffect(() => close.current?.focus({ preventScroll: true }), []);
	useEffect(() => {
		// A completed form can leave focus on the body. A disabled Elanor button can keep
		// focus and prevent the default on every key, including Escape.
		const onEscape = (event: KeyboardEvent) => {
			if (event.key !== "Escape" || event.isComposing) return;
			const target = event.target;
			if (!(target instanceof Element) || (target !== document.body && !pane.current?.contains(target))) return;
			if (event.defaultPrevented && !target.matches("button[data-disabled]")) return;
			onClose();
		};
		document.addEventListener("keydown", onEscape);
		return () => document.removeEventListener("keydown", onEscape);
	}, [onClose]);
	return (
		<Stack align="stretch" aria-label={title} className={styles.pane} data-request-pane="" role="region" ref={pane}>
			<Stack align="center" direction="row" gap="auto">
				{navigation ?? <Heading level={3}>{title}</Heading>}
				<IconButton
					aria-label={text(messages.message("close"))}
					data-sheet-close=""
					ref={close}
					density="default"
					hierarchy="tertiary"
					onClick={onClose}
				>
					<CloseIcon />
				</IconButton>
			</Stack>
			<div className={styles.body}>{children}</div>
		</Stack>
	);
}

/** A sheet's frame: a modal on a wide viewport, a drawer on a phone. */
export function FramedSheet({
	title,
	onClose,
	children,
	navigation,
	bottomDrawer,
}: BrowserProps & { readonly bottomDrawer?: boolean }) {
	const text = useMessageText();
	const icon = useContext(SheetTitleIcon);
	const narrow = useNarrowViewport();
	// The sheet is a modal command scope on its popup: a press inside walks on to the page-level scope, never into the
	// view under it, and while it is open a press whose focus is elsewhere starts here.
	const scope = useOverlayCommandScope();
	const dismissed = (open: boolean) => {
		if (!open) onClose();
	};
	const close = text(messages.message("close"));
	const content = (Title: FrameTitle, Close: FrameClose) => (
		<>
			<Stack align="center" direction="row" gap="auto">
				{navigation ? (
					<>
						<Title className={styles.accessibleTitle}>{title}</Title>
						{navigation}
					</>
				) : icon ? (
					<Stack align="center" direction="row" gap="small">
						{icon}
						<Title>{title}</Title>
					</Stack>
				) : (
					<Title>{title}</Title>
				)}
				<Close
					render={
						<IconButton
							aria-label={close}
							className={bottomDrawer ? undefined : styles.close}
							data-sheet-close=""
							density="default"
							hierarchy="tertiary"
						/>
					}
				>
					<CloseIcon />
				</Close>
			</Stack>
			<div className={styles.body}>
				<CommandScopeProvider scope={scope}>
					<SheetTitleIcon.Provider value={null}>{children}</SheetTitleIcon.Provider>
				</CommandScopeProvider>
			</div>
		</>
	);
	if (narrow && bottomDrawer)
		return (
			<BottomDrawer onOpenChange={dismissed} data-sheet-frame="drawer" ref={scope.ref}>
				{content(Drawer.Title, Drawer.Close)}
			</BottomDrawer>
		);
	if (narrow)
		return (
			<Drawer.Root open onOpenChange={dismissed}>
				<Drawer.VirtualKeyboardProvider>
					<Drawer.Portal>
						<Drawer.Backdrop />
						<Drawer.Viewport className={styles.viewport}>
							<Drawer.Popup className={styles.drawer} data-sheet-frame="drawer" ref={scope.ref}>
								{content(Drawer.Title, Drawer.Close)}
							</Drawer.Popup>
						</Drawer.Viewport>
					</Drawer.Portal>
				</Drawer.VirtualKeyboardProvider>
			</Drawer.Root>
		);
	return (
		<Modal.Root open onOpenChange={dismissed}>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
				<Modal.Viewport>
					<Modal.Popup className={styles.modal} data-sheet-frame="modal" ref={scope.ref}>
						{content(Modal.Title, Modal.Close)}
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** A frame's title part: Elanor's modal's or drawer's. */
type FrameTitle = ComponentType<{ readonly children: ReactNode; readonly className?: string }>;

/** A frame's close part, rendered as the given button: Elanor's modal's or drawer's. */
type FrameClose = ComponentType<{ readonly render: ReactElement; readonly children: ReactNode }>;
