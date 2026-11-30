// The seam between the ported shell (presentational) and the p3 wiring layer that feeds it.

/** One session row of the sidebar, newest activity first. */
export type SidebarSession = {
	readonly id: string;
	readonly title: string;
	/** Last activity, ms since epoch: the row's time label. */
	readonly at?: number | undefined;
	/** The agent works there now. */
	readonly ongoing?: boolean | undefined;
	readonly unread?: boolean | undefined;
};

export type ShellData = {
	/** The sessions, newest first; undefined while loading. */
	readonly sessions: readonly SidebarSession[] | undefined;
	/** The open session, or undefined for the new-session screen. */
	readonly selected: string | undefined;
	readonly onSelect: (id: string) => void;
	readonly onNew: () => void;
	/** Absent: the row offers no archive. */
	/** Absent: the row offers no rename. */
	readonly onRename?: ((id: string, title: string) => void) | undefined;
	readonly onArchive?: ((id: string) => void) | undefined;
	/** The Settings button; absent: not shown. */
	readonly onSettings?: (() => void) | undefined;
};
