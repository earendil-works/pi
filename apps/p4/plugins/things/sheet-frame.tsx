// The things plugin's `SheetFrame` (the token is `/v1/web`'s, `contract.web.ts`): the frame every sheet and dialog of
// the page draws in (target §18, §21), Elanor's `Modal` from 48rem of the viewport, a full-screen `Drawer` below, since
// a sheet covers the page, not its container. Each dismissal (Escape, the close button, the backdrop, a swipe down)
// calls `onClose`, which is the owner's `sheet.close()`: the frame never closes itself, the owner's sheet entry decides
// (`useSheet`), so Back and the close button are one path.

import { Drawer, IconButton, Modal, Stack } from "@earendil-works/elanor-react";
import { CloseIcon } from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { useSyncExternalStore } from "react";
import type { SheetFrameProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./sheet-frame.module.css";
import { useMessageText } from "./texts.ts";

/** A sheet's frame: a modal on a wide viewport, a full-screen drawer on a phone. */
export function FramedSheet({ title, onClose, children }: SheetFrameProps) {
	const text = useMessageText();
	const narrow = useSyncExternalStore(subscribeNarrow, isNarrow);
	const dismissed = (open: boolean) => {
		if (!open) onClose();
	};
	const close = text(messages.message("close"));
	const content = (Title: FrameTitle, Close: FrameClose) => (
		<>
			<Stack align="center" direction="row" gap="auto">
				<Title>{title}</Title>
				<Close render={<IconButton aria-label={close} data-sheet-close="" />}>
					<CloseIcon />
				</Close>
			</Stack>
			<div className={styles.body}>{children}</div>
		</>
	);
	if (narrow)
		return (
			<Drawer.Root open onOpenChange={dismissed}>
				<Drawer.Portal>
					<Drawer.Backdrop />
					<Drawer.Viewport>
						<Drawer.Popup className={styles.drawer} data-sheet-frame="drawer">
							{content(Drawer.Title, Drawer.Close)}
						</Drawer.Popup>
					</Drawer.Viewport>
				</Drawer.Portal>
			</Drawer.Root>
		);
	return (
		<Modal.Root open onOpenChange={dismissed}>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup className={styles.modal} data-sheet-frame="modal">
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

/** Below 48rem of the viewport: the phone's form. */
const NARROW = "(width < 48rem)";

/** Whether the viewport is narrow now. */
function isNarrow(): boolean {
	return matchMedia(NARROW).matches;
}

/** Subscribes `changed` to the viewport crossing 48rem. */
function subscribeNarrow(changed: () => void): () => void {
	const query = matchMedia(NARROW);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}
