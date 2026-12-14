// How long ago something happened, as session lists show it (`TimeAgo`, target §20 "Sessions in lists"): its largest
// whole unit, narrow ("2m", "1h", "3d") in the reader's language, kept current by one minute clock every shown time
// shares (its timer runs only while one is shown); nothing for a time never seen (`NO_TIME`). The coding rail's session
// rows and the subagents' list draw it.

import { type EpochMs, NO_TIME } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { createElement, type HTMLAttributes, useSyncExternalStore } from "react";
import { messages } from "./messages.ts";

/** How long ago `at` was, in a span with `props` (see the file's head); nothing for `NO_TIME`. */
export function TimeAgo({ at, ...props }: { readonly at: EpochMs } & HTMLAttributes<HTMLSpanElement>) {
	const { locale } = useMessages(messages);
	const now = useSyncExternalStore(minutes.subscribe, minutes.read, minutes.read);
	if (at === NO_TIME) return null;
	// Made without JSX: the page contract imports this file, and node reads it in plugins' tests.
	return createElement("span", props, ago(now - at, locale));
}

/** A duration as its largest whole unit, narrow ("2m", "1h", "3d") in `locale`; under a minute, "0m". */
function ago(ms: number, locale: string | undefined): string {
	const minutes = Math.max(0, Math.floor(ms / MINUTE));
	const [count, unit] =
		minutes < 60
			? [minutes, "minute"]
			: minutes < 24 * 60
				? [Math.floor(minutes / 60), "hour"]
				: [Math.floor(minutes / (24 * 60)), "day"];
	return formatOf(locale, unit).format(count);
}

/** The formats made, by locale and unit: one per pair (a few languages, three units), not one per render. */
const formats = new Map<string, Intl.NumberFormat>();

/** `unit`'s narrow format in `locale`. */
function formatOf(locale: string | undefined, unit: string): Intl.NumberFormat {
	const key = `${locale ?? ""}|${unit}`;
	let format = formats.get(key);
	if (format === undefined) {
		format = new Intl.NumberFormat(locale, { style: "unit", unit, unitDisplay: "narrow" });
		formats.set(key, format);
	}
	return format;
}

const MINUTE = 60_000;

/** One clock for every shown time: the time, read again each minute while any is shown. */
const minutes = minuteClock();

/**
 * A minute clock for `useSyncExternalStore`: its timer runs only while it has subscribers; without one it reads the
 * time to the minute (the same snapshot within a minute, as the store needs), so a time shown after a quiet spell is
 * current from its first frame.
 */
function minuteClock() {
	let now = thisMinute();
	let timer: ReturnType<typeof setInterval> | undefined;
	const listeners = new Set<() => void>();
	return {
		read: () => (timer === undefined ? thisMinute() : now),
		subscribe: (listener: () => void) => {
			listeners.add(listener);
			if (timer === undefined) {
				now = thisMinute();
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

/** The time now, to the minute. */
function thisMinute(): EpochMs {
	return (Math.floor(Date.now() / MINUTE) * MINUTE) as EpochMs;
}
