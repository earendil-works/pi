// A session's side pane (target §20, "The session frame"): the entries of `SessionParts`' `side` slot, one as a pane,
// several as tabs in plugin order, the shown one hosted over its own piece of the address (the entry `sidePart` made
// parses it with its own shape: a malformed piece falls back to the entry's start). On a desktop it sits right of the
// conversation, its width the device's (`side-width.ts`, resized by the divider); on a phone it is a full-screen
// drawer from the right, the frame's sheet (`side-moves.ts`: Back closes it). A quick look from Elanor's parts.

import { Drawer, IconButton, Tabs, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import { CloseIcon, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { ReactNode, Ref } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import type { SidePart } from "./session-parts.ts";
import type { SideMoves } from "./side-moves.ts";

/** What both forms of the pane draw from. */
type PaneProps = {
	readonly session: SessionId;
	readonly entries: readonly SidePart[];
	readonly shown: SidePart;
	readonly piece: readonly string[];
	readonly moves: SideMoves;
};

/** The desktop's pane, `width` its share of the frame's body (a flex basis the divider changes while dragged). */
export function SidePane({
	width,
	pane,
	...props
}: PaneProps & { readonly width: number; readonly pane: Ref<HTMLElement> }) {
	const text = useMessageText();
	return (
		<aside
			aria-label={text(props.shown.title)}
			className={styles.side}
			data-coding-side={props.shown.part}
			ref={pane}
			style={{ flexBasis: `${width * 100}%` }}
		>
			<PaneContent {...props} />
		</aside>
	);
}

/** The phone's pane: a full-screen drawer from the right, closed through the frame's sheet, named by the shown entry. */
export function SideSheet(props: PaneProps) {
	const text = useMessageText();
	return (
		<Drawer.Root onOpenChange={(open) => (open ? undefined : props.moves.close())} open swipeDirection="right">
			<Drawer.Portal>
				<Drawer.Backdrop />
				<Drawer.Viewport>
					{/* Named also with tabs, where no title shows: the drawer's title is the single entry's. */}
					<Drawer.Popup
						aria-label={text(props.shown.title)}
						className={styles.sideSheet}
						data-coding-side-sheet={props.shown.part}
					>
						<PaneContent {...props} Title={Drawer.Title} />
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

/**
 * The pane's bar (its title, or its tabs; the close button) over the shown entry, which with tabs is the active tab's
 * panel (the tab names it).
 */
function PaneContent({
	session,
	entries,
	shown,
	piece,
	moves,
	Title = Text,
}: PaneProps & { readonly Title?: (props: { readonly children: ReactNode }) => ReactNode }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const close = (
		<IconButton aria-label={t("closeSide")} data-coding-side-close="" hierarchy="tertiary" onClick={moves.close}>
			<CloseIcon />
		</IconButton>
	);
	const entry = <shown.component onPiece={moves.onPiece} piece={piece} session={session} />;
	if (entries.length === 1)
		return (
			<>
				<div className={styles.sideBar}>
					<Title>{text(shown.title)}</Title>
					{close}
				</div>
				<div className={styles.sideBody}>{entry}</div>
			</>
		);
	return (
		// Elanor's Tabs answers its value untyped: the values are the entries' parts.
		<Tabs.Root className={styles.sideTabs} onValueChange={(part) => moves.select(part as string)} value={shown.part}>
			<div className={styles.sideBar}>
				<Tabs.List data-coding-side-tabs="">
					{entries.map(({ part, title, Icon }) => (
						<Tabs.Tab data-coding-side-tab={part} key={part} value={part}>
							<Icon />
							{text(title)}
						</Tabs.Tab>
					))}
				</Tabs.List>
				{close}
			</div>
			<Tabs.Panel className={styles.sideBody} data-coding-side-panel={shown.part} value={shown.part}>
				{entry}
			</Tabs.Panel>
		</Tabs.Root>
	);
}
