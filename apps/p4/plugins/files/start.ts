// Where Files starts in a session: the session's location (its agent thing's `location`: a machine and a folder), else
// This device at its home folder (which only the machine knows: `Files.home`), else nowhere, which the pane says. The pane opens there without a piece of
// its own; a tool card's link resolves a relative path against it.

import { AgentKind, idOf, type MachineId, MachineV1, type SessionId, ThisDevice } from "@earendil-works/p4/v1";
import { useHeld, useLive, useThings, useWatch } from "@earendil-works/p4/v1/web";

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
	const own = nearest?.from === null ? nearest : undefined;
	const agent = useLive(
		useHeld(AgentKind.contract, own === undefined ? undefined : { workspace: session, thing: own.thing }),
	);
	const held = useWatch(agent?.location);
	const devices = useThings(session, { kind: ThisDevice });
	// No agent thing of its own the reader sees (the list answered without one): no location.
	const location = own === undefined ? (agents.kind === "loading" ? undefined : null) : held;
	if (location === undefined) return LOADING;
	if (location !== null) return { kind: "at", machine: location.machine, folder: location.folder };
	if (devices.kind === "loading") return LOADING;
	const device = devices.kind === "ready" ? devices.rows.at(-1) : undefined;
	const machine = device === undefined ? undefined : idOf(MachineV1, device);
	// The list answered without This device, or refused: nowhere to start.
	return machine === undefined ? NONE : { kind: "at", machine, folder: undefined };
}
