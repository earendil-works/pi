// ⋯ in the title bar: the items that don't fit (`title-bar-fold.ts`), in a popover on a desktop, a sheet on a phone.
// The panel is an element the fold moves the folded items' own content into while it is open, so they work there as
// in the bar. A press of one of them closes ⋯ first (before the control's own handler runs, so a sheet it opens comes
// after ⋯'s is gone), but for a control opening a popup of its own, anchored to it. ⋯ closes too when nothing is left
// folded, and when the viewport crosses the phone's width (its form's component goes, and with it its sheet or popup).

import { IconButton, Popover } from "@earendil-works/elanor-react";
import { MoreHorizIcon, SheetFrame, useMessages, usePopup, useSheet } from "@earendil-works/pi-roam/v1/web";
import { type MouseEvent, useEffect } from "react";
import { messages } from "./messages.ts";
import styles from "./title-bar.module.css";
import touch from "./top-bar.module.css";

/** ⋯ for `folded` items in the bar's `form`; `onPanel` takes its panel's element while it is open, `null` after. */
export function MoreItems({
	folded,
	form,
	onPanel,
}: {
	readonly folded: number;
	readonly form: "desktop" | "phone";
	readonly onPanel: (element: HTMLElement | null) => void;
}) {
	return form === "phone" ? (
		<MoreSheet folded={folded} onPanel={onPanel} />
	) : (
		<MorePopover folded={folded} onPanel={onPanel} />
	);
}

type FormProps = { readonly folded: number; readonly onPanel: (element: HTMLElement | null) => void };

/** The desktop's ⋯: a popover under it. */
function MorePopover({ folded, onPanel }: FormProps) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const { open, onOpenChange } = popup;
	useEffect(() => {
		if (open && folded === 0) onOpenChange(false);
	}, [open, folded, onOpenChange]);
	return (
		<Popover.Root {...popup}>
			<Popover.Trigger
				render={
					<IconButton
						aria-label={t("more")}
						className={styles.more}
						data-title-bar-more=""
						hidden={folded === 0}
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={t("more")} data-title-bar-panel="">
						<div
							className={styles.panel}
							onClickCapture={(event) => closing(event) && onOpenChange(false)}
							ref={onPanel}
						/>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The phone's ⋯'s look: a touch target, as the chrome's own buttons there. */
const PHONE_MORE = `${styles.more} ${touch.touch}`;

/** The phone's ⋯: a sheet, a history entry Back closes. */
function MoreSheet({ folded, onPanel }: FormProps) {
	const { t } = useMessages(messages);
	const sheet = useSheet();
	const open = sheet.isOpen("more");
	const { close } = sheet;
	useEffect(() => {
		if (open && folded === 0) close();
	}, [open, folded, close]);
	return (
		<>
			<IconButton
				aria-label={t("more")}
				className={PHONE_MORE}
				data-title-bar-more=""
				hidden={folded === 0}
				hierarchy="tertiary"
				onClick={() => sheet.open("more")}
			>
				<MoreHorizIcon />
			</IconButton>
			{open ? (
				<SheetFrame onClose={close} title={t("more")}>
					<div
						className={styles.panel}
						data-title-bar-panel=""
						onClickCapture={(event) => closing(event) && close()}
						ref={onPanel}
					/>
				</SheetFrame>
			) : null}
		</>
	);
}

/** Whether a press in the panel closes ⋯: one on a button or link that opens no popup of its own. */
function closing(event: MouseEvent<HTMLElement>): boolean {
	// The press's target: the browser's, an `EventTarget`; an element inside the panel.
	const control = event.target instanceof Element ? event.target.closest("button, a") : null;
	if (control === null || !event.currentTarget.contains(control)) return false;
	const popup = control.getAttribute("aria-haspopup");
	return popup === null || popup === "false";
}
