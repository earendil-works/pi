// The things plugin's `SheetFrame` (`/v1/web`'s token): the frame every sheet and dialog of the page draws in.
// Elanor's `Modal` from 48rem of the viewport, a full-screen `Drawer` below, since a sheet covers the page, not its
// container.
// The frame never closes itself: each dismissal calls `onClose`, the owner's `sheet.close()`, so Back and the close
// button are one path.

import { Drawer, IconButton, Modal, Stack } from "@earendil-works/elanor-react";
import { thingsMessages as messages } from "@earendil-works/p4/v1";
import { CloseIcon, useMessageText, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { CommandScopeProvider, type SheetFrameProps, useOverlayCommandScope } from "@earendil-works/p4/v1/web/kit";
import { type ComponentType, createContext, type ReactElement, type ReactNode, useContext } from "react";
import styles from "./sheet-frame.module.css";

/** The icon or Back button before this frame's title. Nested pickers keep their own titles. */
export const SheetTitleIcon = createContext<ReactNode>(null);

/** A sheet's frame: a modal on a wide viewport, a full-screen drawer on a phone. */
export function FramedSheet({ title, onClose, children }: SheetFrameProps) {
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
				{icon ? (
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
							className={styles.close}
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
type FrameTitle = ComponentType<{ readonly children: ReactNode }>;

/** A frame's close part, rendered as the given button: Elanor's modal's or drawer's. */
type FrameClose = ComponentType<{ readonly render: ReactElement; readonly children: ReactNode }>;
