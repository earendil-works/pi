// A session's agent thing on the page (target §9): its kind's last row living right here (rows come nearest last),
// held once per page with the members a session's views read (its choices and its conversations), so the composer,
// the location line and the main conversation share one reference. The main conversation (`useMainConversation`) is A's
// `main`: `undefined` until A answers it.

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { useHeld, useLive, useThings, useWatch } from "@earendil-works/p4/v1/web";
import { AgentKind } from "./contract.ts";

/** What a session's views read of its agent thing beyond its plain members. */
const FOLLOW = { follow: ["settings", "conversations"] } as const;

/** Session `session`'s agent thing, held (`undefined` while its row or its reference loads). */
export function useSessionAgent(session: SessionId) {
	const listed = useThings(session, { kind: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	return useLive(
		useHeld(
			AgentKind.contract,
			nearest?.from === null ? { workspace: session, thing: nearest.thing } : undefined,
			FOLLOW,
		),
	);
}

/** Session `session`'s main conversation: A's `main`, `undefined` until A answers it. */
export function useMainConversation(session: SessionId): ConversationKey | undefined {
	return useWatch(useSessionAgent(session)?.main) ?? undefined;
}
