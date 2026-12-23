// Chat mode in a session's composer (`sessions.md`, "Chat mode"): each person's own choice, per session and device, kept
// in browser storage (a stored page slot). It is decided once, the first time the person's composer shows the session:
// on when someone else is here then (`SessionPresence`), off when the person is alone. From then on only the person
// switches it: someone joining or leaving changes nothing, so a person who was talking to Pi keeps doing so when a
// second one joins, and whoever joins starts in chat mode.

import { type GroupId, lit, nul, type PersonId, type SessionId, ShareList, union } from "@earendil-works/pi-roam/v1";
import { AgentKind, FIRST_HERE, SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { slotOf, useHeld, useHeldEach, useHost, usePageSlot, useThings } from "@earendil-works/pi-roam/v1/web";
import type { NotReady } from "@earendil-works/pi-roam/v1/web/sessions";
import { createContext, useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ChatMember, NO_GROUP } from "./chat-member.ts";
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

/** A saved chat is waiting for access: keep the draft editable, but don't send it to Pi by default. */
export const ChatPending = createContext(false);

/**
 * Presence sets the initial mode. Only grants on the session's own agent thing decide who else can send.
 * Share lists groups as groups: start with one member of each. Grow only a group that has more to check.
 */
export function useOtherSender(
	session: SessionId,
	reader: PersonId | undefined,
): { kind: "shared" | "solo" } | NotReady {
	const agents = useThings(session, { kind: AgentKind });
	const own = agents.kind === "ready" ? agents.rows.at(-1) : undefined;
	const thing = reader !== undefined && own?.from === null ? own.thing : undefined;
	const share = useHeld(ShareList, thing === undefined ? undefined : { workspace: session, thing }, ["list"]);
	const rows = share.kind === "ready" ? share.held.data.list.rows : undefined;
	const [widths, setWidths] = useState<ReadonlyMap<GroupId, number>>(new Map());
	const checks = useMemo(() => {
		const questions = [];
		if (thing === undefined || rows === undefined) return [];
		for (const [row, { party }] of rows.entries()) {
			if (party.kind === "agent" || (party.kind === "person" && party.person === reader)) continue;
			const group = party.kind === "group" ? party.group : NO_GROUP;
			const count = group === NO_GROUP ? 1 : (widths.get(group) ?? 1);
			for (let index = 0; index < count; index++) questions.push({ session, thing, row, group, index });
		}
		return questions;
	}, [rows, reader, session, thing, widths]);
	const members = useHeldEach(ChatMember, checks, ["result"]);
	if (reader === undefined) return { kind: "solo" };
	if (agents.kind !== "ready") return agents;
	if (share.kind !== "ready") return share;
	const found = members.findIndex((member) => member.kind === "ready" && member.held.data.result.sends);
	const waiting = members.find((member) => member.kind === "loading");
	// Only keep the prefix needed to find a sender. Shrink it too, on a removal or an earlier grant.
	const next = new Map<GroupId, number>();
	for (const [i, { group, index }] of checks.entries()) {
		if (group === NO_GROUP || index !== 0) continue;
		const first = members[i]!;
		const count = widths.get(group) ?? 1;
		const size = first.kind === "ready" ? first.held.data.result.size : count;
		const wanted =
			found >= 0 ? (checks[found]!.group === group ? checks[found]!.index + 1 : 1) : waiting ? count : count * 2;
		const width = Math.min(size, wanted);
		if (width > 1) next.set(group, width);
	}
	if (next.size !== widths.size || [...next].some(([group, width]) => widths.get(group) !== width)) {
		setWidths(next);
		return { kind: "loading" };
	}
	if (found >= 0) return { kind: "shared" };
	return waiting ?? members.find((member) => member.kind !== "ready") ?? { kind: "solo" };
}

/** What the decision reads of the presence. */
const PRESENCE = ["count", "first"] as const;

/**
 * Decides `person`'s chat mode in session `session` once (see the file's head), rendered only while it is undecided,
 * so the presence's changes render nothing once it is: on when someone else is here. It waits for the presence to
 * count the person, else a second person would look alone.
 */
export function DecideChatMode({ session, person }: { readonly session: SessionId; readonly person: PersonId }) {
	// The composer can know its person a tick before the slot does. Decide only against the saved choice.
	const mode = slotOf(useHost(), ChatModes, partOf(session, person));
	const ready = useSyncExternalStore(mode.subscribe, mode.ready);
	const presence = useHeld(SessionPresence, { session }, PRESENCE);
	const data = presence.kind === "ready" ? presence.held.data : undefined;
	const count = data?.count;
	// Counted: among the first by name, or more are here than those (then surely someone else is).
	const counted = data !== undefined && (data.count > FIRST_HERE || data.first.some((row) => row.person === person));
	useEffect(() => {
		if (ready && counted && count !== undefined) mode.set((before) => before ?? (count > 1 ? "chat" : "direct"));
	}, [ready, counted, count, mode]);
	return null;
}

/** The slot's part for `person` in `session` (a person's id, a UUID, holds no `:`). */
function partOf(session: SessionId, person: PersonId): string {
	return `${person}:${session}`;
}
