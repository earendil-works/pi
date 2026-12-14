// Where Files starts in a session: the session's location (its agent thing's `location`: a machine and a folder), else
// This device at its home folder (which only the machine knows: `Files.home`), else nowhere, which the pane says. The pane opens there without a piece of
// its own; a tool card's link resolves a relative path against it. A pane in a subagent's view starts where that
// subagent works (its run's place while one is under way, else its chosen one: target §9 "Subagents"). Outside a
// session (the start screen, a place a chip names) it starts where a session made there would work: the nearest
// session defaults' location (`usePlaceStart`), else This device at its home (`useHomeStart`), as the `file` mention
// source searches each scope. A view of a conversation (`ConversationStart`) reads where a subagent works only in a
// conversation's view, main or subagent, starts where its run under way works while one is (a main conversation moved
// to another machine keeps working where its run started until its next run: target §9), else where it is chosen to
// work; that read follows the session's conversations, which every conversation's activity changes, so what it draws
// with is one object while it says the same and renders only when it changes. A read that fails (the session's agent
// thing, its main conversation, the defaults, This device's list) is a failure the reader is shown, never another
// machine. Each answer is one object while it says the same.

import { type IdOf, idOf, type SessionId, type ThingListRow, type WorkspaceId } from "@earendil-works/p4/v1";
import { type MachineId, MachineV1, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { type Hold, useErrorText, useThing, useThings, type WholeHold } from "@earendil-works/p4/v1/web";
import { useConversationLocation, useMainConversation, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import { memo, type ReactNode, useMemo } from "react";

/**
 * Where Files starts: not known yet, a machine and a folder on it (`undefined`: its home folder), nowhere (no location
 * and no This device for the reader here), or not to be known (a read it depends on failed: its words).
 */
export type FilesStart =
	| { readonly kind: "loading" }
	| { readonly kind: "at"; readonly machine: MachineId; readonly folder: string | undefined }
	| { readonly kind: "none" }
	| { readonly kind: "failed"; readonly error: string };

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
	const errorText = useErrorText();
	return useKept(sessionStart(own, agents, agent, devices, errorText));
}

/** The session's start from its own agent thing `own` (`agent`, held), else This device's home (`devices`). */
function sessionStart(
	own: IdOf<typeof AgentKind> | undefined,
	agents: WholeHold<ThingListRow>,
	agent: Hold<(typeof AgentKind)["contract"], typeof LOCATION>,
	devices: WholeHold<ThingListRow>,
	errorText: (error: unknown) => string,
): FilesStart {
	if (agents.kind === "failed") return { kind: "failed", error: errorText(agents.error) };
	// No agent thing of its own the reader sees (the list answered without one), or one they can't read: no location.
	if (own === undefined) return agents.kind === "loading" ? LOADING : homeStart(devices, errorText);
	if (agent.kind === "loading") return LOADING;
	if (agent.kind === "failed") return { kind: "failed", error: agent.error };
	const location = agent.kind === "ready" ? agent.held.data.location : null;
	if (location !== null) return { kind: "at", machine: location.machine, folder: location.folder };
	return homeStart(devices, errorText);
}

/** What the start reads of the session's agent thing. */
const LOCATION = ["location"] as const;

/** Where Files starts at This device's home as seen from `workspace` (see `homeStart`). */
export function useHomeStart(workspace: WorkspaceId): FilesStart {
	const devices = useThings(workspace, { kind: ThisDevice });
	return useKept(homeStart(devices, useErrorText()));
}

/**
 * Where Files starts in workspace `workspace` before or without a session there: where a session made there would work,
 * the nearest session defaults' location (`null`, none, or none the reader may read: This device at its home).
 */
export function usePlaceStart(workspace: WorkspaceId): FilesStart {
	const nearest = useNearestDefaults(workspace);
	// Held beside the defaults, not after them: one wave either way.
	const devices = useThings(workspace, { kind: ThisDevice });
	const errorText = useErrorText();
	const location = (nearest.kind === "ready" ? nearest.defaults?.location : undefined) ?? null;
	return useKept(
		nearest.kind === "loading"
			? LOADING
			: nearest.kind === "failed"
				? { kind: "failed", error: nearest.error }
				: location !== null
					? { kind: "at", machine: location.machine, folder: location.folder }
					: homeStart(devices, errorText),
	);
}

/**
 * This device at its home, from `devices` (This device's rows there, nearest last); nowhere where it has none or the
 * reader may not list it; a failed list says why.
 */
function homeStart(devices: WholeHold<ThingListRow>, errorText: (error: unknown) => string): FilesStart {
	if (devices.kind === "loading") return LOADING;
	if (devices.kind === "failed") return { kind: "failed", error: errorText(devices.error) };
	const device = devices.kind === "ready" ? devices.rows.at(-1) : undefined;
	const machine = device === undefined ? undefined : idOf(MachineV1, device);
	// The list answered without This device, or refused: nowhere to start.
	return machine === undefined ? NONE : { kind: "at", machine, folder: undefined };
}

/** `start` as one object while it says the same: its kind, machine and folder, or its failure's words. */
function useKept(start: FilesStart): FilesStart {
	const { kind } = start;
	const machine = start.kind === "at" ? start.machine : undefined;
	const folder = start.kind === "at" ? start.folder : undefined;
	const error = start.kind === "failed" ? start.error : undefined;
	return useMemo((): FilesStart => {
		if (machine !== undefined) return { kind: "at", machine, folder };
		if (error !== undefined) return { kind: "failed", error };
		return kind === "none" ? NONE : LOADING;
	}, [kind, machine, folder, error]);
}

/** What draws a conversation's start: given it, each time it changes. */
type StartChildren = (start: FilesStart) => ReactNode;

/**
 * Where Files starts in a view of session `session` bound to `conversation`, drawn by `children`: where that
 * conversation works (its run's place while one is under way, else its chosen one), else the session's start
 * (`useFilesStart`). Loading until the session's main conversation is known; its failure is the start's. `children`
 * draws again only when the start changes, not at each activity of the session that the read follows.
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
	const where = useConversationLocation(session, conversation);
	const sessions = useFilesStart(session);
	// Where it works now: its run's place (`null`: nowhere) while one is under way, else its chosen one; the main
	// conversation's chosen one is the session's start.
	const at =
		where.kind !== "ready"
			? undefined
			: where.running !== undefined
				? where.running
				: main.kind === "ready" && main.main === conversation
					? undefined
					: where.chosen;
	const start = useKept(
		main.kind === "failed"
			? { kind: "failed", error: main.error }
			: main.kind === "loading" || where.kind === "loading"
				? LOADING
				: where.kind === "failed"
					? { kind: "failed", error: where.error }
					: at === null || at === undefined
						? sessions
						: { kind: "at", machine: at.machine, folder: at.folder },
	);
	return <Drawn render={children} start={start} />;
}

/** A start drawn by `render`: again only when either changes. */
const Drawn = memo(function Drawn({ start, render }: { readonly start: FilesStart; readonly render: StartChildren }) {
	return render(start);
});
