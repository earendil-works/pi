// The Coding frame's person-scoped Inbox hold, count and invalidation signal.

import { type PersonId, type RequestId, RequestInbox } from "@earendil-works/p4/v1";
import { PageConnection, useAction, useHeld, useRegistry } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

export function useInbox(person: PersonId | undefined) {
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
		async (after?: RequestId) => {
			const { held, connected } = generation.serverRevision;
			if (held === undefined || !connected) return undefined;
			const reply = await overlap((ctx) =>
				held.plain.actionablePage({ limit: 25, ...(after === undefined ? {} : { after }) }, ctx),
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
		count: current?.count,
		countFailed: current !== undefined && current.count === undefined,
		refresh,
		retryCount,
		retake: () => setRetaking(true),
		load,
	};
}
