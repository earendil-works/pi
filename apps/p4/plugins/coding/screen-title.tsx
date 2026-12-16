// What the main area shows, named in the window's title bar (`TitleBarTitle`), only while the rail is out of view (a
// phone, whose rail is a closed drawer; a collapsed sidebar): the expanded rail selects what shows, so then the bar
// names nothing, and without it nothing else would say what the reader is working on. The title is the session or the
// focus by its name (a subagent's breadcrumb for a session bound to one), the subtitle the place it is in, none for
// Global: every path starts there, so it says nothing (names.md, "The root on the page"). Nothing is
// held while the rail shows. Settings faces, the start screen and the Plugins page name themselves in their content.

import { Pi, type SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { GroupIcon, PersonIcon, type Target, useKindIcon, useLocate, useNames } from "@earendil-works/p4/v1/web";
import { TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import { SubagentTitle } from "@earendil-works/p4/v1/web/subagents";
import { type ComponentType, useContext } from "react";
import { RailHidden } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { HeaderMark } from "./session-header.tsx";

/**
 * Session `session`'s title in the title bar while the rail is out of view: its status mark and name, or, bound to a
 * `subagent`'s `conversation`, its breadcrumb; the place it is in under it.
 */
export function SessionTitle(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly subagent: boolean;
}) {
	return useContext(RailHidden) ? <ShownSessionTitle {...props} /> : null;
}

/** The session's title (see `SessionTitle`), its name and place from its `Locate`, which the page holds anyway. */
function ShownSessionTitle({
	session,
	conversation,
	subagent,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly subagent: boolean;
}) {
	const shown = useShown({ kind: "workspace", workspace: session });
	return (
		<TitleBarTitle
			icon={subagent ? undefined : <HeaderMark session={session} />}
			subtitle={shown.place}
			title={
				subagent && conversation !== undefined ? (
					<SubagentTitle conversation={conversation} session={session} />
				) : (
					<span className={styles.titleName} data-coding-title="session">
						{shown.name}
					</span>
				)
			}
		/>
	);
}

/** The focus `target`'s title in the title bar while the rail is out of view: its kind's icon, its name, its place. */
export function FocusTitle({ target }: { readonly target: Target }) {
	return useContext(RailHidden) ? <ShownFocusTitle target={target} /> : null;
}

/** The focus's title (see `FocusTitle`). */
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
