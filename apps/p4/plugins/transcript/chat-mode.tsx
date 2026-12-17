// Chat mode in a session's composer (`sessions.md`, "Chat mode"): each person's own choice, per session and device, kept
// in browser storage (a stored page slot). It is decided once, the first time the person's composer shows the session:
// on when someone else is here then (`SessionPresence`), off when the person is alone. From then on only the person
// switches it: someone joining or leaving changes nothing, so a person who was talking to Pi keeps doing so when a
// second one joins, and whoever joins starts in chat mode.

import { lit, nul, type PersonId, type SessionId, union } from "@earendil-works/p4/v1";
import { FIRST_HERE, SessionPresence } from "@earendil-works/p4/v1/sessions";
import { useHeld, usePageSlot } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo } from "react";
import type { ComposerChat } from "./contract.web.ts";
import { transcriptWeb } from "./web-plugin.ts";

/** A person's chat mode in a session: `chat` (on), `direct` (off), `null` until it is decided. */
type Mode = "chat" | "direct" | null;

/**
 * Each person's chat mode by person and session, kept per device (`null` until decided). A record read back goes
 * through the schema (a trust boundary: another version's shape is dropped, and decided again).
 */
const ChatModes = transcriptWeb.pageSlot<Mode>("chat-mode", {
	initial: null,
	stored: { version: 1, schema: union([lit("chat"), lit("direct"), nul()]) },
});

/**
 * `person`'s chat mode in session `session` and its switch (see the file's head); `undefined` until it is decided:
 * render `DecideChatMode` meanwhile.
 */
export function useChatMode(session: SessionId, person: PersonId | undefined): ComposerChat | undefined {
	// No person yet (the page doesn't know its reader): no mode, and the slot's empty part is never set.
	const [stored, setMode] = usePageSlot(ChatModes, person === undefined ? "" : partOf(session, person));
	const mode = person === undefined ? null : stored;
	const toggle = useCallback(() => setMode((before) => (before === "chat" ? "direct" : "chat")), [setMode]);
	return useMemo(() => (mode === null ? undefined : { on: mode === "chat", toggle }), [mode, toggle]);
}

/** What the decision reads of the presence. */
const PRESENCE = ["count", "first"] as const;

/**
 * Decides `person`'s chat mode in session `session` once (see the file's head), rendered only while it is undecided,
 * so the presence's changes render nothing once it is: on when someone else is here. It waits for the presence to
 * count the person, else a second person would look alone.
 */
export function DecideChatMode({ session, person }: { readonly session: SessionId; readonly person: PersonId }) {
	const [, setMode] = usePageSlot(ChatModes, partOf(session, person));
	const presence = useHeld(SessionPresence, { session }, PRESENCE);
	const data = presence.kind === "ready" ? presence.held.data : undefined;
	const count = data?.count;
	// Counted: among the first by name, or more are here than those (then surely someone else is).
	const counted = data !== undefined && (data.count > FIRST_HERE || data.first.some((row) => row.person === person));
	useEffect(() => {
		if (counted && count !== undefined) setMode((before) => before ?? (count > 1 ? "chat" : "direct"));
	}, [counted, count, setMode]);
	return null;
}

/** The slot's part for `person` in `session` (a person's id, a UUID, holds no `:`). */
function partOf(session: SessionId, person: PersonId): string {
	return `${person}:${session}`;
}
