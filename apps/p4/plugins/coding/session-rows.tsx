// The coding plugin's look for session rows in the rail (its `CodingRailRows` entry, target §20): the session's status
// mark as the row's icon (`SessionMark` over the row's presence; an idle one the session's own icon) and its last activity as the row's line ("2m", "1h",
// "3d", in the reader's language), which a clock shared by every row keeps current once a minute. The mark's
// implementation is taken once for the rail (`SessionMarks`, provided by the frame), never once per row.

import type { EpochMs } from "@earendil-works/p4/v1";
import { ChatBubbleIcon, markOf, type SessionMarkProps, useMessages } from "@earendil-works/p4/v1/web";
import { type ComponentType, createContext, useContext, useSyncExternalStore } from "react";
import type { RailRow } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./rail.module.css";

/** `SessionMark`'s implementation, taken once by the app's frame (`useComponent`). */
export const SessionMarks = createContext<ComponentType<SessionMarkProps> | undefined>(undefined);

/**
 * A session row's icon: its status mark while it has one (unread, working, failed), else the session's own icon, so
 * every row's name starts at the same place; an inert row has none.
 */
export function SessionMarkIcon({ row }: { readonly row: RailRow }) {
	const Mark = useContext(SessionMarks);
	if (row.kind !== "workspace" || row.presence.kind !== "present") return null;
	if (Mark === undefined || markOf(row.presence) === "idle") return <ChatBubbleIcon />;
	return <Mark row={row.presence} />;
}

/** A session row's line: how long ago it was last active, current to the minute. */
export function SessionTime({ row }: { readonly row: RailRow }) {
	const { locale } = useMessages(messages);
	const now = useSyncExternalStore(minutes.subscribe, minutes.read, minutes.read);
	if (row.kind !== "workspace" || row.presence.kind !== "present" || row.presence.touchedAt === 0) return null;
	return (
		<span className={styles.from} data-coding-session-time="">
			{ago(now - row.presence.touchedAt, locale)}
		</span>
	);
}

/** A duration as its largest whole unit, narrow ("2m", "1h", "3d"); under a minute, "0m". */
export function ago(ms: number, locale: string | undefined): string {
	const minutes = Math.max(0, Math.floor(ms / MINUTE));
	const [count, unit] =
		minutes < 60
			? [minutes, "minute"]
			: minutes < 24 * 60
				? [Math.floor(minutes / 60), "hour"]
				: [Math.floor(minutes / (24 * 60)), "day"];
	return new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" }).format(count);
}

const MINUTE = 60_000;

/** One clock for every row: the time, read again each minute while any row shows a time. */
const minutes = minuteClock();

/** A minute clock for `useSyncExternalStore`: its timer runs only while it has subscribers. */
function minuteClock() {
	let now = Date.now() as EpochMs;
	let timer: ReturnType<typeof setInterval> | undefined;
	const listeners = new Set<() => void>();
	return {
		read: () => now,
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			if (timer === undefined) {
				now = Date.now() as EpochMs;
				timer = setInterval(() => {
					now = Date.now() as EpochMs;
					for (const notify of listeners) notify();
				}, MINUTE);
			}
			return () => {
				listeners.delete(listener);
				if (listeners.size > 0) return;
				clearInterval(timer);
				timer = undefined;
			};
		},
	};
}
