// Where Files starts in a session: the session's location (its agent thing's `location`: a machine and a folder), else
// This device at its home folder (which only the machine knows: `Files.home`), else nowhere, which the pane says. The pane opens there without a piece of
// its own; a tool card's link resolves a relative path against it. A pane in a subagent's view starts where that
// subagent works (its run's place while one is under way, else its chosen one: target §9 "Subagents"). Outside a
// session (the start screen, a place a chip names) it starts where a session made there would work: the nearest
// session defaults' location (`usePlaceStart`), else This device at its home (`useHomeStart`), as the `file` mention
// source searches each scope.

import { idOf, type SessionId, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { useThing, useThings, type WholeHold } from "@earendil-works/p4/v1/web";
import { useConversationLocation, useMainConversation, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";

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
	// No agent thing of its own the reader sees (the list answered without one), or one they can't read: no location.
	if (own === undefined) return agents.kind === "loading" ? LOADING : homeStart(devices);
	if (agent.kind === "loading") return LOADING;
	const location = agent.kind === "ready" ? agent.held.data.location : null;
	if (location !== null) return { kind: "at", machine: location.machine, folder: location.folder };
	return homeStart(devices);
}

/** What the start reads of the session's agent thing. */
const LOCATION = ["location"] as const;

/** Where Files starts at This device's home as seen from `workspace` (see `homeStart`). */
export function useHomeStart(workspace: WorkspaceId): FilesStart {
	return homeStart(useThings(workspace, { kind: ThisDevice }));
}

/**
 * Where Files starts in workspace `workspace` before or without a session there: where a session made there would work,
 * the nearest session defaults' location (`null`, none, or none the reader may read: This device at its home).
 */
export function usePlaceStart(workspace: WorkspaceId): FilesStart {
	const { defaults, known } = useNearestDefaults(workspace);
	// Held beside the defaults, not after them: one wave either way.
	const devices = useThings(workspace, { kind: ThisDevice });
	if (!known) return LOADING;
	const location = defaults?.location ?? null;
	if (location !== null) return { kind: "at", machine: location.machine, folder: location.folder };
	return homeStart(devices);
}

/** This device at its home, from `devices` (This device's rows there, nearest last); nowhere where it has none. */
function homeStart(devices: WholeHold<ThingListRow>): FilesStart {
	if (devices.kind === "loading") return LOADING;
	const device = devices.kind === "ready" ? devices.rows.at(-1) : undefined;
	const machine = device === undefined ? undefined : idOf(MachineV1, device);
	// The list answered without This device, or refused: nowhere to start.
	return machine === undefined ? NONE : { kind: "at", machine, folder: undefined };
}

/**
 * Where Files starts in a view of session `session` bound to `conversation`: the session's start (`useFilesStart`) for
 * the main one; for a subagent, where it works (its run's place, else its chosen one), else the session's start.
 */
export function useConversationStart(session: SessionId, conversation: ConversationKey): FilesStart {
	const main = useMainConversation(session);
	const where = useConversationLocation(session, conversation);
	const sessions = useFilesStart(session);
	if (main === undefined) return LOADING;
	if (conversation === main) return sessions;
	if (where === undefined) return LOADING;
	const at = where.running ?? where.chosen;
	return at === null ? sessions : { kind: "at", machine: at.machine, folder: at.folder };
}
