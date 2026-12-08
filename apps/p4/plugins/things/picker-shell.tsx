// `PickerShell` (`/v1/web`): the one frame of a picker a trigger opens (Where, the folder picker, where a session
// runs): on a wide viewport a popover from the trigger (`usePopup`: closed when the page traverses), on a phone a
// sheet titled `title` (`useSheet`, its own history entry: Back closes it first), the same choices in both. The sheet
// stays a sheet while open when the viewport widens, so the person never loses their place. Each opening starts the
// choices afresh (a picker's step state starts at its first step). A press on an element the choices replaced at that
// press (a step's row) is inside, not outside: the popover stays.

import { Popover } from "@earendil-works/elanor-react";
import { SheetFrame, useNarrowViewport, usePopup, useSheet } from "@earendil-works/p4/v1/web";
import { cloneElement, type ReactElement, type ReactNode, useState } from "react";
import styles from "./picker-shell.module.css";

/** Test and probe hooks the popover and the sheet's body carry. */
type Data = Readonly<Record<`data-${string}`, string>>;

/**
 * `trigger` (a button element) opening `children` (given the close, which a pick calls) in a popover or a sheet (see the
 * file's head); `align` the popover's side of the trigger.
 */
export function PickerShell({
	trigger,
	title,
	align = "start",
	data,
	children,
}: {
	readonly trigger: ReactElement<{ readonly onClick?: () => void }>;
	readonly title: string;
	readonly align?: "start" | "end";
	readonly data?: Data;
	readonly children: (close: () => void) => ReactNode;
}) {
	const narrow = useNarrowViewport();
	const sheet = useSheet();
	const popup = usePopup();
	// Each opening's choices are keyed by it: one reopened while its last close still fades starts afresh.
	const [opening, setOpening] = useState(0);
	const close = () => {
		if (sheet.isOpen(SHEET)) sheet.close();
		popup.onOpenChange(false);
	};
	if (narrow || sheet.isOpen(SHEET))
		return (
			<>
				{cloneElement(trigger, {
					onClick: () => {
						setOpening((count) => count + 1);
						sheet.open(SHEET);
					},
				})}
				{sheet.isOpen(SHEET) ? (
					<SheetFrame onClose={sheet.close} title={title}>
						<div className={styles.sheet} key={opening} {...data}>
							{children(close)}
						</div>
					</SheetFrame>
				) : null}
			</>
		);
	return (
		<Popover.Root
			onOpenChange={(open, details) => {
				if (open) setOpening((count) => count + 1);
				if (open || !pressedReplaced(details)) popup.onOpenChange(open);
			}}
			open={popup.open}
		>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner align={align} sideOffset={4}>
					<Popover.Popup aria-label={title} className={styles.popup} key={opening} {...data}>
						{children(close)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** Whether a close is a press "outside" on an element no longer in the page (see the file's head). */
function pressedReplaced(details: { readonly reason: string; readonly event: Event }): boolean {
	// A DOM event's target: a trust boundary of the browser's.
	return (
		details.reason === "outside-press" && details.event.target instanceof Node && !details.event.target.isConnected
	);
}

/** The picker's sheet on a phone. */
const SHEET = "picker";
