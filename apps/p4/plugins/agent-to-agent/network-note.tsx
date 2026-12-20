// The note on Share where people given access here could talk to the sessions of a network through the agents there
// (`ShareParts`, at a place's or a session's Share and in its invite link's sheet): the network is the agent to agent
// thing in effect at the place, named by the place it lives at in the reader's words (Global for Pi); nothing on a
// thing's Share, where none is in effect, or while it has messaging, reading answers and stopping all switched off. A
// refusal or a failure of what it reads, the place's name too, is said where the note would be.

import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	inEffectOf,
	NotAvailable,
	RowNote,
	useMessages,
	useNames,
	useTargetNames,
	useThing,
	useThings,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import type { SharePartProps } from "@earendil-works/p4/v1/web/things";
import { type MessagesId, MessagesKind } from "./contract.ts";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";

/** The note (see the file's head): none on a thing's Share, before anything is held. */
export function NetworkNote({ workspace, thing }: SharePartProps) {
	return thing === undefined ? <WorkspaceNote workspace={workspace} /> : null;
}

/** The note on `workspace`'s Share, for the network in effect there. */
function WorkspaceNote({ workspace }: { readonly workspace: WorkspaceId }) {
	const things = useThings(workspace, { kind: MessagesKind });
	if (things.kind !== "ready") return <HoldState hold={things} />;
	const row = inEffectOf(things.rows, MessagesKind.name);
	const network = row === undefined ? undefined : idOf(MessagesKind, row);
	return row === undefined || network === undefined ? null : (
		<Note network={network} place={row.from ?? workspace} workspace={workspace} />
	);
}

/** What the note reads of the place. */
const INFO = ["info"] as const;

/** What it reads of the thing in effect: its switches. */
const SWITCHES = ["disabled"] as const;

/** The tools whose being on lets people act on the network's other sessions. */
const ACTING = ["send", "answer", "stop"] as const;

/** The note for `network`, living at `place`, seen from `workspace`. */
function Note({
	workspace,
	network,
	place,
}: {
	readonly workspace: WorkspaceId;
	readonly network: MessagesId;
	readonly place: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useThing(MessagesKind, workspace, network, SWITCHES);
	const here = useWorkspace(workspace, INFO);
	const targets = useTargetNames({ workspaces: [place] });
	// Each ready hold's data read before any branch, so none is read and never used.
	const off = held.kind === "ready" ? held.held.data.disabled : undefined;
	const info = here.kind === "ready" ? here.held.data.info : undefined;
	if (held.kind !== "ready") return <HoldState hold={held} />;
	if (here.kind !== "ready") return <HoldState hold={here} />;
	if (ACTING.every((tool) => off?.includes(tool))) return null;
	const target = targets.workspaces.get(place);
	// Settled without the place's name (refused, gone, failed): said, never dropped silently.
	if (target === undefined) return targets.loading ? null : <NotAvailable />;
	const session = info?.kind === SessionWorkspace.name;
	const name = names.place(target.kind, target.name);
	return <RowNote data={{ "data-a2a-network": network }}>{t(session ? "shareSession" : "sharePlace", name)}</RowNote>;
}
