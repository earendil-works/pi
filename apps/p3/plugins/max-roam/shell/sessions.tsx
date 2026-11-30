// The sidebar's sessions: "New" (the chat's new-session screen), "Search & actions" (a place for now), and the list,
// newest activity first, each by its title. Ported from p2 Elanor's plugins/sessions/web.tsx as presentational
// components:
// PORT: all p2 data (Sessions/SessionStatus/SessionReads contracts, useObject, routes/navigate, readAhead,
// useParkedRoute, useLastKnown, useOwner) is replaced by props (shell/data.ts's `ShellData`).

import { Input, Menu, Separator, SideNavigation, Stack, Text } from "@earendil-works/elanor-react";
import { AddIcon, MoreHorizIcon, SearchIcon } from "@earendil-works/p3/v1/web";
import { type ComponentType, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from "react";
// PORT: Elanor 0.1.1 has no ContextMenu; the local shim stands in.
import { ContextMenu } from "../ui/context-menu/index.ts";
import { IconButton } from "../ui/index.ts";
import type { ShellData, SidebarSession } from "./data.ts";
import styles from "./sessions.module.css";

/** A screen worked by touch: the archive button is larger there. */
const TOUCH = "(pointer: coarse)";

function useMedia(query: string): boolean {
	return useSyncExternalStore(
		(change) => {
			const list = matchMedia(query);
			list.addEventListener("change", change);
			return () => list.removeEventListener("change", change);
		},
		() => matchMedia(query).matches,
	);
}

/**
 * PORT: new, not in p2 Elanor (p2 Elanor's rows carry no time label; the seam asks for one). The row's time label: a
 * short relative form of the session's last activity, refreshed each minute.
 */
function timeLabel(at: number, now: number): string {
	const gone = Math.max(0, now - at);
	const minutes = Math.floor(gone / 60_000);
	if (minutes < 1) return "now";
	if (minutes < 60) return `${minutes}m`;
	const hours = Math.floor(minutes / 60);
	if (hours < 24) return `${hours}h`;
	const days = Math.floor(hours / 24);
	if (days < 7) return `${days}d`;
	return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The minute now, ticking: what the time labels are read against. */
function useMinute(): number {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 60_000);
		return () => clearInterval(timer);
	}, []);
	return now;
}

export function SessionList({ sessions, selected, onSelect, onNew, onRename, onArchive }: ShellData) {
	const touch = useMedia(TOUCH);
	const now = useMinute();
	return (
		<>
			<SideNavigation.Root aria-label="Sessions">
				<SideNavigation.List>
					{/* A new session: the chat's new-session screen, its composer. */}
					<SideNavigation.Item>
						<SideNavigation.Link
							href="#"
							iconStart={<AddIcon />}
							active={selected === undefined}
							onClick={(event) => {
								event.preventDefault();
								onNew();
							}}
						>
							New
						</SideNavigation.Link>
					</SideNavigation.Item>
					{/* Search and actions: one place for both, for now; pressed, it does nothing yet. */}
					<SideNavigation.Item>
						<SideNavigation.Link href="#" iconStart={<SearchIcon />} onClick={(event) => event.preventDefault()}>
							Search &amp; actions
						</SideNavigation.Link>
					</SideNavigation.Item>
				</SideNavigation.List>
				{/* These apart from the sessions: what can be done, not one of them. */}
				<Separator className={styles.divider} />
				<SideNavigation.List>
					{sessions?.map((session) => (
						<SessionRow
							key={session.id}
							session={session}
							now={now}
							active={selected === session.id}
							busy={session.ongoing === true}
							unread={session.unread === true}
							touch={touch}
							onOpen={() => onSelect(session.id)}
							onRename={onRename ? (toTitle) => onRename(session.id, toTitle) : undefined}
							onArchive={onArchive ? () => onArchive(session.id) : undefined}
						/>
					))}
				</SideNavigation.List>
			</SideNavigation.Root>
			{!sessions ? (
				<Text className={styles.muted}>Loading sessions…</Text>
			) : (
				!sessions.length && <Text className={styles.muted}>No sessions yet.</Text>
			)}
		</>
	);
}

/** The title's field in its row's place (p2 Elanor's): Enter or leaving it keeps the new title, Escape the old. */
function RenameField({ title, onDone }: { title: string; onDone: (title: string | undefined) => void }) {
	const [value, setValue] = useState(title);
	const done = useRef(false);
	const finish = (next: string | undefined): void => {
		if (done.current) return;
		done.current = true;
		const trimmed = next?.trim();
		onDone(trimmed ? trimmed : undefined);
	};
	return (
		<Input
			aria-label="Session title"
			className={styles.rename}
			value={value}
			// The reader asked to rename it: the field is where they write.
			autoFocus
			onFocus={(event) => event.currentTarget.select()}
			onValueChange={setValue}
			onBlur={() => finish(value)}
			onKeyDown={(event) => {
				if (event.key === "Enter") {
					event.preventDefault();
					finish(value);
				} else if (event.key === "Escape") {
					event.preventDefault();
					finish(undefined);
				}
			}}
		/>
	);
}

/**
 * A session in the list: its title, which opens it, and its time label. What can be done with it (rename, archive)
 * in a menu: from the button at the row's end (shown under the pointer, and always on a touch screen), or at a press
 * of the secondary button anywhere on the row (a long press on a touch screen). Renamed, the title is a field in
 * place. While its agent works (`busy`), a blue dot breathes where the menu button is; with an answer not read yet
 * (`unread`), a still grey one: the button takes its place under the pointer, with the keyboard on the row, or its
 * menu open.
 */
function SessionRow({
	session,
	now,
	active,
	busy,
	unread,
	touch,
	onOpen,
	onRename,
	onArchive,
}: {
	session: SidebarSession;
	now: number;
	active: boolean;
	busy: boolean;
	unread: boolean;
	touch: boolean;
	onOpen: () => void;
	onRename: ((title: string) => void) | undefined;
	onArchive: (() => void) | undefined;
}) {
	const title = session.title || "Untitled";
	const [renaming, setRenaming] = useState(false);
	// Closed for Rename, the menu leaves the focus to the field that takes the title's place, not to its button.
	const toField = useRef(false);
	const finalFocus = (): boolean => {
		const leave = toField.current;
		toField.current = false;
		return !leave;
	};
	// PORT: typed loosely enough for both Elanor's Menu.Item and the local ContextMenu shim's (p2 Elanor used Elanor for
	// both).
	const items = (Item: ComponentType<{ onClick?: () => void; children?: ReactNode }>) => (
		<>
			{onRename && (
				<Item
					onClick={() => {
						toField.current = true;
						setRenaming(true);
					}}
				>
					Rename
				</Item>
			)}
			{onArchive && <Item onClick={onArchive}>Archive</Item>}
		</>
	);
	const link = (
		<SideNavigation.Link
			href="#"
			active={active}
			className={onArchive || busy || unread ? styles.link : undefined}
			onClick={(event) => {
				event.preventDefault();
				onOpen();
			}}
		>
			<span className={styles.label}>
				<span className={styles.title}>{title}</span>
				{session.at !== undefined && <span className={styles.when}>{timeLabel(session.at, now)}</span>}
			</span>
		</SideNavigation.Link>
	);
	if (renaming && onRename)
		return (
			<SideNavigation.Item className={styles.item}>
				<RenameField
					title={session.title}
					onDone={(next) => {
						setRenaming(false);
						if (next !== undefined && next !== session.title) onRename(next);
					}}
				/>
			</SideNavigation.Item>
		);
	const dot = busy ? (
		<span className={`${styles.dot} ${styles.busy}`} role="img" aria-label="Working" />
	) : unread ? (
		<span className={`${styles.dot} ${styles.unread}`} role="img" aria-label="Unread answer" />
	) : null;
	if (!onArchive && !onRename)
		return (
			<SideNavigation.Item className={styles.item}>
				{link}
				{dot}
			</SideNavigation.Item>
		);
	return (
		<SideNavigation.Item className={styles.item} data-dot={busy || unread || undefined}>
			<ContextMenu.Root>
				<ContextMenu.Trigger render={<div className={styles.row} />}>{link}</ContextMenu.Trigger>
				<ContextMenu.Portal>
					<ContextMenu.Positioner>
						<ContextMenu.Popup className={styles.menu} finalFocus={finalFocus}>
							{items(ContextMenu.Item)}
						</ContextMenu.Popup>
					</ContextMenu.Positioner>
				</ContextMenu.Portal>
			</ContextMenu.Root>
			{/* After the link, so it is drawn over the link's fill. */}
			{dot}
			<Menu.Root>
				<Menu.Trigger
					className={styles.more}
					render={<IconButton size={touch ? "medium" : "small"} aria-label={`More for "${title}"`} />}
				>
					<MoreHorizIcon />
				</Menu.Trigger>
				<Menu.Portal>
					{/* Placed once, as the button is when pressed: it grows under the finger and springs back, and a menu that
					    followed it moved sideways as it opened (owner). */}
					{/* 4px below the button's fill and flush with its end: the button's box is past its fill each way, 8px
					    on a touch screen (a finger's target), 2px with a pointer. */}
					<Menu.Positioner
						align="end"
						sideOffset={touch ? -4 : 2}
						alignOffset={touch ? 8 : 2}
						disableAnchorTracking
					>
						<Menu.Popup className={styles.menu} finalFocus={finalFocus}>
							{items(Menu.Item)}
						</Menu.Popup>
					</Menu.Positioner>
				</Menu.Portal>
			</Menu.Root>
		</SideNavigation.Item>
	);
}

export function SessionsSidebar(data: ShellData) {
	return (
		// As wide as the sidebar, no wider: a long title is cut short, and the list never scrolls sideways.
		<Stack gap="medium" align="stretch">
			<SessionList {...data} />
		</Stack>
	);
}
