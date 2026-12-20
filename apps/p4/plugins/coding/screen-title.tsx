// What the main area shows, named in the window's title bar (`TitleBarTitle`), only while the rail is out of view (a
// phone, whose rail is a closed drawer; a collapsed sidebar): the expanded rail selects what shows, so then the bar
// names nothing, and without it nothing else would say what the reader is working on. The title is the session or the
// focus by its name, the subtitle the place it is in, none for
// Global: every path starts there, so it says nothing (names.md, "The root on the page"). Nothing is
// held while the rail shows. Settings faces, the start screen and the Plugins page name themselves in their content.
// What the title shows is the `CodingScreenTitle` token's (the built-in here, or a plugin's replacement).

import { Pi, type SessionId } from "@earendil-works/p4/v1";
import { GroupIcon, PersonIcon, type Target, useKindIcon, useLocate, useNames } from "@earendil-works/p4/v1/web";
import { TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import { type ComponentType, type ReactNode, useContext, useMemo } from "react";
import { RailHidden } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { type CodingScreenShows, CodingScreenTitle, type CodingScreenTitleProps } from "./contract.web.ts";
import { HeaderMark } from "./session-header.tsx";

/**
 * Session `session`'s title in the title bar while the rail is out of view (`CodingScreenTitle`; the built-in: its
 * status mark, name and place).
 */
export function SessionTitle({ session }: { readonly session: SessionId }) {
	const shows = useMemo(() => ({ kind: "session", session }) as const, [session]);
	return useContext(RailHidden) ? <CodingScreenTitle BuiltIn={BuiltInTitle} shows={shows} /> : null;
}

/** The focus `target`'s title in the title bar while the rail is out of view (`CodingScreenTitle`). */
export function FocusTitle({ target }: { readonly target: Target }) {
	const shows = useMemo(() => ({ kind: "focus", target }) as const, [target]);
	return useContext(RailHidden) ? <CodingScreenTitle BuiltIn={BuiltInTitle} shows={shows} /> : null;
}

/** The built-in `CodingScreenTitle`. */
export function CodingScreenTitleImpl({ shows }: CodingScreenTitleProps) {
	return <BuiltInTitle shows={shows} />;
}

/** The built-in title of what shows, by its kind. */
function BuiltInTitle({ shows }: { readonly shows: CodingScreenShows }) {
	switch (shows.kind) {
		case "session":
			return <ShownSessionTitle session={shows.session} />;
		case "focus":
			return <ShownFocusTitle target={shows.target} />;
	}
}

/** The session's title: its status mark and name, the place it is in, from its `Locate`, which the page holds anyway. */
export function ShownSessionTitle({
	session,
	render,
}: {
	readonly session: SessionId;
	readonly render?: (heading: ReactNode) => ReactNode;
}) {
	const shown = useShown({ kind: "workspace", workspace: session });
	return (
		<TitleBarTitle
			icon={<HeaderMark session={session} />}
			render={render}
			subtitle={shown.place}
			title={
				<span className={styles.titleName} data-coding-title="session">
					{shown.name}
				</span>
			}
		/>
	);
}

/** The focus's title: its kind's icon, its name, the place it is in. */
function ShownFocusTitle({ target }: { readonly target: Target }) {
	const { name, place, Icon } = useShown(target);
	return (
		<TitleBarTitle
			icon={
				Icon === undefined ? undefined : (
					<span className={styles.titleMark}>
						<Icon />
					</span>
				)
			}
			subtitle={place}
			title={
				<span className={styles.titleName} data-coding-title={target.kind}>
					{name}
				</span>
			}
		/>
	);
}

/**
 * What `target` is called, the place it is in (none at Global) and its icon, once located (nothing while it loads or
 * isn't theirs).
 */
function useShown(target: Target): {
	readonly name: string;
	readonly place: string | undefined;
	readonly Icon: ComponentType | undefined;
} {
	const names = useNames();
	const iconOf = useKindIcon();
	const located = useLocate(target);
	if (located.kind !== "ready") return { name: "", place: undefined, Icon: undefined };
	const { path } = located;
	// A workspace's path ends at itself, so its place is the row above; anything else's ends at its place.
	const at = path.at(located.placement === "workspace" ? -2 : -1);
	const place = at === undefined || at.kind === Pi.name ? undefined : names.place(at.kind, at.name);
	switch (located.placement) {
		case "people":
			return { name: located.row.name, place, Icon: target.kind === "group" ? GroupIcon : PersonIcon };
		case "group":
			return { name: located.row.name, place, Icon: GroupIcon };
		case "workspace":
			return { name: names.place(located.row.kind, located.row.name), place, Icon: undefined };
		default:
			return { name: names.thing(located.row.kind, located.row.name), place, Icon: iconOf(located.row.kind) };
	}
}
