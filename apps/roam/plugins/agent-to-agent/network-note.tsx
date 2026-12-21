// The note on Share where people given access here could talk to the sessions of a network through the agents there
// (`ShareParts`, at a place's or a session's Share and in its invite link's sheet): the network is the agent to agent
// thing in effect at the place, named by the place it lives at in the reader's words (Global for Pi); nothing on a
// thing's Share, where none is in effect, or while it has messaging, reading answers and stopping all switched off.
// One hold (`NetworkInEffect`, the server's composition of those) beside the place's own, which Share holds already, so
// the note costs Share no wave of its own. A refusal or a failure of what it reads is said where the note would be.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { RowNote, useHeld, useMessages, useNames, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import type { SharePartProps } from "@earendil-works/pi-roam/v1/web/things";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";
import { NetworkInEffect } from "./own.ts";

/** The note (see the file's head): none on a thing's Share, before anything is held. */
export function NetworkNote({ workspace, thing }: SharePartProps) {
	return thing === undefined ? <WorkspaceNote workspace={workspace} /> : null;
}

/** What the note reads of the network in effect. */
const NETWORK = ["network"] as const;

/** What it reads of the place. */
const INFO = ["info"] as const;

/** The note on `workspace`'s Share, for the network in effect there. */
function WorkspaceNote({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useHeld(NetworkInEffect, { workspace }, NETWORK);
	const here = useWorkspace(workspace, INFO);
	// Each ready hold's data read before any branch, so none is read and never used.
	const network = held.kind === "ready" ? held.held.data.network : undefined;
	const info = here.kind === "ready" ? here.held.data.info : undefined;
	if (held.kind !== "ready") return <HoldState hold={held} />;
	if (here.kind !== "ready") return <HoldState hold={here} />;
	if (network?.kind !== "network") return null;
	const session = info?.kind === SessionWorkspace.name;
	const name = names.place(network.place.kind, network.place.name);
	return (
		<RowNote data={{ "data-a2a-network": network.thing }}>{t(session ? "shareSession" : "sharePlace", name)}</RowNote>
	);
}
