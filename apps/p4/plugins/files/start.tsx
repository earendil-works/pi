// Where Files starts in a session: the session's location (its agent thing's `location`: a machine and a folder), else
// This device at its home folder (which only the machine knows: `Files.home`), else nowhere, which the pane says. The pane opens there without a piece of
// its own; a tool card's link resolves a relative path against it. A pane in a subagent's view starts where that
// subagent works (its run's place while one is under way, else its chosen one: target §9 "Subagents"). Outside a
// session (the start screen, a place a chip names) it starts where a session made there would work: the nearest
// session defaults' location (`usePlaceStart`), else This device at its home (`useHomeStart`), as the `file` mention
// source searches each scope. A view of a conversation (`ConversationStart`) reads where a subagent works only in a
// subagent's view: the main conversation's view never reads the session's conversations (every conversation's activity
// changes them). Each answer is one object while it says the same.

import { type IdOf, idOf, type SessionId, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { type Hold, useThing, useThings, type WholeHold } from "@earendil-works/p4/v1/web";
import { useConversationLocation, useMainConversation, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useMemo } from "react";

/**
 * Where Files starts: not known yet, a machine and a folder on it (`undefined`: its home folder), or nowhere (no
 * location and no This device for the reader here).
 */
export type FilesStart =
	| { readonly kind: "loading" }
	| { readonly kind: "at"; readonly machine: MachineId; readonly folder: string | undefined }
	| { readonly kind: "none" };

const LOADING: FilesStart = { kind: "loading" };

const NONE: FilesStart = { kind: "none" };

/** Where Files starts in session `session` (see `FilesStart`). */
export function useFilesStart(session: SessionId): FilesStart {
	// The session's own agent thing: its kind's last row, linked right here (rows come nearest last). Its id is known
	// only once the row is there.
	const agents = useThings(session, { kind: AgentKind });
	const nearest = agents.kind === "ready" ? agents.rows.at(-1) : undefined;
	const own = nearest?.from === null ? idOf(AgentKind, nearest) : undefined;
	const agent = useThing(AgentKind, session, own, LOCATION);
	const devices = useThings(session, { kind: ThisDevice });
	return useKept(sessionStart(own, agents.kind === "loading", agent, devices));
}

/** The session's start from its own agent thing `own` (`agent`, held), else This device's home (`devices`). */
function sessionStart(
	own: IdOf<typeof AgentKind> | undefined,
	listing: boolean,
	agent: Hold<(typeof AgentKind)["contract"], typeof LOCATION>,
	devices: WholeHold<ThingListRow>,
): FilesStart {
	// No agent thing of its own the reader sees (the list answered without one), or one they can't read: no location.
	if (own === undefined) return listing ? LOADING : homeStart(devices);
	if (agent.kind === "loading") return LOADING;
	const location = agent.kind === "ready" ? agent.held.data.location : null;
	if (location !== null) return { kind: "at", machine: location.machine, folder: location.folder };
	return homeStart(devices);
}

/** What the start reads of the session's agent thing. */
const LOCATION = ["location"] as const;

/** Where Files starts at This device's home as seen from `workspace` (see `homeStart`). */
export function useHomeStart(workspace: WorkspaceId): FilesStart {
	return useKept(homeStart(useThings(workspace, { kind: ThisDevice })));
}

/**
 * Where Files starts in workspace `workspace` before or without a session there: where a session made there would work,
 * the nearest session defaults' location (`null`, none, or none the reader may read: This device at its home).
 */
export function usePlaceStart(workspace: WorkspaceId): FilesStart {
	const nearest = useNearestDefaults(workspace);
	// Held beside the defaults, not after them: one wave either way.
	const devices = useThings(workspace, { kind: ThisDevice });
	// Defaults that failed say no location: This device at its home (`FilesStart` has no failure to show).
	const location = (nearest.kind === "ready" ? nearest.defaults?.location : undefined) ?? null;
	return useKept(
		nearest.kind === "loading"
			? LOADING
			: location !== null
				? { kind: "at", machine: location.machine, folder: location.folder }
				: homeStart(devices),
	);
}

/** This device at its home, from `devices` (This device's rows there, nearest last); nowhere where it has none. */
function homeStart(devices: WholeHold<ThingListRow>): FilesStart {
	if (devices.kind === "loading") return LOADING;
	const device = devices.kind === "ready" ? devices.rows.at(-1) : undefined;
	const machine = device === undefined ? undefined : idOf(MachineV1, device);
	// The list answered without This device, or refused: nowhere to start.
	return machine === undefined ? NONE : { kind: "at", machine, folder: undefined };
}

/** `start` as one object while it says the same: its kind, machine and folder. */
function useKept(start: FilesStart): FilesStart {
	const { kind } = start;
	const machine = start.kind === "at" ? start.machine : undefined;
	const folder = start.kind === "at" ? start.folder : undefined;
	return useMemo(
		(): FilesStart => (machine !== undefined ? { kind: "at", machine, folder } : kind === "none" ? NONE : LOADING),
		[kind, machine, folder],
	);
}

/** What draws a conversation's start: given it, each time it changes. */
type StartChildren = (start: FilesStart) => ReactNode;

/**
 * Where Files starts in a view of session `session` bound to `conversation`, drawn by `children`: the session's start
 * (`useFilesStart`) for the main one; for a subagent, where it works (its run's place, else its chosen one), else the
 * session's start. Loading until the session's main conversation is known. A subagent's view draws under its own
 * reader once that is known (what `children` drew before starts afresh); the main one's never reads the session's
 * conversations.
 */
export function ConversationStart({
	session,
	conversation,
	children,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly children: StartChildren;
}) {
	const main = useMainConversation(session);
	if (main.kind === "ready" && main.main !== conversation)
		return <SubagentStart conversation={conversation} session={session} start={children} />;
	// A's hold refused or failed: the session's start, which says so the same way (no location).
	return <MainStart known={main.kind !== "loading"} session={session} start={children} />;
}

/** The main conversation's start: the session's (loading while `known` is false: the main one is not known yet). */
function MainStart({
	session,
	known,
	start,
}: {
	readonly session: SessionId;
	readonly known: boolean;
	readonly start: StartChildren;
}) {
	const sessions = useFilesStart(session);
	return start(known ? sessions : LOADING);
}

/** A subagent's start: where it works, else the session's. */
function SubagentStart({
	session,
	conversation,
	start,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly start: StartChildren;
}) {
	const where = useConversationLocation(session, conversation);
	const sessions = useFilesStart(session);
	// Where it works now: its run's place (`null`: nowhere) while one is under way, else its chosen one.
	const at = where.kind !== "ready" ? undefined : where.running === undefined ? where.chosen : where.running;
	return start(
		useKept(
			// A's hold refused or failed: the session's start, which says so the same way (no location).
			where.kind === "loading"
				? LOADING
				: at === null || at === undefined
					? sessions
					: { kind: "at", machine: at.machine, folder: at.folder },
		),
	);
}
