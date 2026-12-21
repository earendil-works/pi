// The Coding frame's person-scoped Inbox hold, count and invalidation signal.

import {
	type PersonId,
	type RequestId,
	RequestInbox,
	type RequestInboxPage,
	type Static,
} from "@earendil-works/pi-roam/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export type InboxData = ReturnType<typeof useInbox>;
export type InboxTab = "waiting" | "history";

const PAGE_SIZE = 25;

export type Decline = {
	readonly request: RequestId;
	readonly phase: "undo" | "sending" | "failed";
};

// Keep the undo window across navigation and Inbox refreshes, scoped to the signed-in person.
function useDeclines(person: PersonId | undefined) {
	const [queue, setQueue] = useState<{ person: typeof person; items: readonly Decline[] }>({ person, items: [] });
	if (queue.person !== person) setQueue({ person, items: [] });
	const update = useCallback(
		(request: RequestId, previous: Decline | undefined, phase?: Decline["phase"]) => {
			setQueue((current) => {
				if (current.person !== person || current.items.find((item) => item.request === request) !== previous)
					return current;
				const items = current.items.filter((item) => item.request !== request);
				if (phase) items.push({ request, phase });
				return { person, items };
			});
		},
		[person],
	);
	return { items: queue.items, update };
}

export function useInbox(person: PersonId | undefined) {
	const declines = useDeclines(person);
	const [retaking, setRetaking] = useState(false);
	const hold = useHeld(RequestInbox, retaking || person === undefined ? undefined : {}, ["revision"]);
	useEffect(() => {
		if (retaking) setRetaking(false);
	}, [retaking]);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const connection = useRegistry(PageConnection);
	const connected = connection === undefined || connection === "connected";
	const serverRevision = useMemo(() => ({ person, revision, connected, held }), [person, revision, connected, held]);
	const [refreshes, setRefreshes] = useState(0);
	const generation = useMemo(() => ({ serverRevision, refreshes }), [serverRevision, refreshes]);
	const committed = useRef(serverRevision);
	useLayoutEffect(() => {
		committed.current = serverRevision;
	}, [serverRevision]);
	const refresh = useCallback((from: object) => {
		// Chord normally delivers the write's revision before its reply. A still-current generation needs an explicit reread.
		if (from === committed.current) setRefreshes((before) => before + 1);
	}, []);
	const [countRetries, setCountRetries] = useState(0);
	const retryCount = useCallback(() => setCountRetries((before) => before + 1), []);
	const countGeneration = useMemo(() => ({ generation, countRetries }), [generation, countRetries]);
	const overlap = useAction(held).overlap;
	const load = useCallback(
		async (tab: InboxTab, after: RequestId | undefined, limit: number) => {
			const { held, connected } = generation.serverRevision;
			if (held === undefined || !connected) return undefined;
			const cursor = { limit, ...(after === undefined ? {} : { after }) };
			const reply = await overlap((ctx) =>
				tab === "history"
					? held.plain.page({ ...cursor, closed: true }, ctx)
					: held.plain.actionablePage(cursor, ctx),
			);
			return reply.kind === "done" ? reply.value : undefined;
		},
		[generation, overlap],
	);
	const [read, setRead] = useState<{ generation: object; count: number | undefined }>();
	const current = read?.generation === countGeneration ? read : undefined;
	useEffect(() => {
		if (held === undefined || !connected) return;
		let active = true;
		queueMicrotask(() => {
			if (!active) return;
			void overlap((ctx) => held.plain.count({}, ctx)).then((reply) => {
				if (active)
					setRead({ generation: countGeneration, count: reply.kind === "done" ? reply.value : undefined });
			});
		});
		return () => {
			active = false;
		};
	}, [held, connected, countGeneration, overlap]);
	return {
		hold,
		serverRevision,
		connected,
		declines,
		count:
			current?.count === undefined
				? undefined
				: Math.max(0, current.count - declines.items.filter((item) => item.phase !== "failed").length),
		countFailed: current !== undefined && current.count === undefined,
		refresh,
		retryCount,
		retake: () => setRetaking(true),
		load,
	};
}

type InboxPage = Static<typeof RequestInboxPage>;

type PageRead =
	| { kind: "loading" }
	| { kind: "failed" }
	| { kind: "ready"; page: InboxPage; more: "preview" | "idle" | "loading" | "failed" };

/** Keep loaded pages across tab switches and direct request links. Check for History with just one row. */
export function useInboxPage(load: InboxData["load"], tab: InboxTab, activeTab: InboxTab | undefined) {
	const [shown, setShown] = useState<{ load: typeof load; value: PageRead }>();
	const current = shown?.load === load ? shown.value : undefined;
	const read = useCallback(
		(previous?: InboxPage, limit = PAGE_SIZE) => {
			const pending: PageRead = previous ? { kind: "ready", page: previous, more: "loading" } : { kind: "loading" };
			setShown({ load, value: pending });
			void load(tab, previous?.next, limit).then((page) => {
				let value: PageRead;
				if (page === undefined) {
					value = previous ? { kind: "ready", page: previous, more: "failed" } : { kind: "failed" };
				} else {
					const rows = previous ? [...previous.rows, ...page.rows] : page.rows;
					const more = limit === 1 && page.next !== undefined ? "preview" : "idle";
					value = { kind: "ready", page: { ...page, rows }, more };
				}
				setShown((before) => (before?.value === pending ? { load, value } : before));
			});
		},
		[load, tab],
	);
	useEffect(() => {
		const checkOnly = tab !== activeTab;
		if (activeTab === undefined || (checkOnly && tab !== "history")) return;
		if (current && (checkOnly || current.kind !== "ready" || current.more !== "preview")) return;
		let active = true;
		queueMicrotask(() => {
			if (!active) return;
			// Continue from the check's cursor when History opens instead of reading its first row again.
			if (current) read(current.page, PAGE_SIZE - current.page.rows.length);
			else read(undefined, checkOnly ? 1 : PAGE_SIZE);
		});
		return () => {
			active = false;
		};
	}, [activeTab, tab, current, read]);
	return { current, read };
}
