// Where an agent at a place works, for the prompt plugin's page parts that list what a location gives (the AGENTS.md
// files', the skills' and the prompt templates' Settings parts, the skills' `@` source, the templates' `/` source). In
// a session: where a conversation works now (its run's place while it runs, else its chosen one; the main conversation
// when none is named). Before or without a session: where a new session there starts, the nearest Session defaults'
// location, else This device at its home (as the reader sees This device there: none listed, its home isn't theirs to
// look at). And `PlaceList`, the list under a Settings part's switches at every place: in a session for its main
// conversation's agent, at a project or Global for a new session's, shown only under the thing in effect at the place
// as the reader sees it (the place's things of the kind, the last let in on and not disabled there); shown under
// another thing, one line says a nearer one applies.

import {
	type FolderPath,
	type KindName,
	type SessionId,
	sessionOf,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { overrideStateOf, useLocate, useThings } from "@earendil-works/p4/v1/web";
import { useConversationLocation, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import type { ComponentType, ReactNode } from "react";
import type { AgentsFilesKind, SkillsKind, TemplatesKind } from "./contract.ts";
import { HOME_FOLDER } from "./listed-location.ts";

/**
 * Where an agent works: not known yet, nowhere (a session working on no machine), not the reader's to look at (no This
 * device for them there), or a machine and a folder (`HOME_FOLDER`: its home).
 */
export type PlaceLocation =
	| { readonly kind: "reading" }
	| { readonly kind: "nowhere" }
	| { readonly kind: "denied" }
	| { readonly kind: "at"; readonly machine: MachineId; readonly folder: FolderPath | typeof HOME_FOLDER };

const READING: PlaceLocation = { kind: "reading" };

const DENIED: PlaceLocation = { kind: "denied" };

/** Where `session`'s `conversation` (its main one when `undefined`) works now: its run's place, else its chosen one. */
export function useConversationHere(session: SessionId, conversation: ConversationKey | undefined): PlaceLocation {
	const location = useConversationLocation(session, conversation);
	if (location.kind === "loading") return READING;
	// A's hold refused or failed: nothing of it the reader may look at (`PlaceLocation` has no failure to show).
	if (location.kind !== "ready") return DENIED;
	const at = location.running === undefined ? location.chosen : location.running;
	return at === null ? { kind: "nowhere" } : { kind: "at", machine: at.machine, folder: at.folder };
}

/** Where a new session at `workspace` starts: the nearest Session defaults' location, else This device's home. */
export function useNewSessionHere(workspace: WorkspaceId): PlaceLocation {
	const nearest = useNearestDefaults(workspace);
	// Held beside the defaults, not after them: one wave either way.
	const home = useHomeHere(workspace);
	if (nearest.kind === "loading") return READING;
	// Defaults that failed say no location: This device's home, as when there are none.
	const at = (nearest.kind === "ready" ? nearest.defaults?.location : undefined) ?? null;
	return at === null ? home : { kind: "at", machine: at.machine, folder: at.folder };
}

/** This device at its home, as the reader sees This device at `workspace`. */
export function useHomeHere(workspace: WorkspaceId): PlaceLocation {
	const devices = useThings(workspace, { kind: ThisDevice });
	if (devices.kind === "loading") return READING;
	// This device's thing is a machine.
	const device = devices.kind === "ready" ? (devices.rows[0]?.thing as MachineId | undefined) : undefined;
	return device === undefined ? { kind: "denied" } : { kind: "at", machine: device, folder: HOME_FOLDER };
}

/** A kind whose Settings part lists what a location gives. */
type ListedKind = typeof AgentsFilesKind | typeof SkillsKind | typeof TemplatesKind;

/** What `PlaceList` shows the list with: where, and under which heading (a session's agent, or new sessions here). */
export type ListAt = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly folder: FolderPath | typeof HOME_FOLDER;
	readonly heading: "session" | "new";
};

/** A line instead of the list: not known yet, nowhere, not the reader's, or a nearer thing applies. */
export type PlaceLine = "reading" | "nowhere" | "denied" | "other";

/** What `PlaceList` takes: the part's place, thing and kind, and how its kind draws a line and its list. */
type PlaceListProps = {
	readonly workspace: WorkspaceId;
	readonly thing: ThingId;
	readonly kind: ListedKind;
	readonly Line: ComponentType<{ readonly line: PlaceLine }>;
	readonly list: (at: ListAt) => ReactNode;
};

/** Under a Settings part's switches, what an agent at the place gets (see the file's head). */
export function PlaceList(props: PlaceListProps) {
	const session = useSessionHere(props.workspace, props.thing);
	return session === undefined ? <NewSessionsList {...props} /> : <SessionList {...props} session={session} />;
}

/**
 * The session the part is shown at, when the place is a session workspace (as its path says); `undefined` elsewhere.
 * No request of its own: every Settings part is drawn by `ThingPart`, which holds this same Locate.
 */
function useSessionHere(workspace: WorkspaceId, thing: ThingId): SessionId | undefined {
	const located = useLocate({ workspace, thing });
	return located.kind === "ready" && located.path.at(-1)?.kind === SessionWorkspace.name
		? sessionOf(workspace)
		: undefined;
}

/** In a session: what its main conversation's agent gets, where it works now. */
function SessionList({ session, ...props }: PlaceListProps & { readonly session: SessionId }) {
	return <InEffect {...props} heading="session" location={useConversationHere(session, undefined)} />;
}

/** At a project or Global: what new sessions there get, where they start. */
function NewSessionsList(props: PlaceListProps) {
	return <InEffect {...props} heading="new" location={useNewSessionHere(props.workspace)} />;
}

/**
 * The thing of `kind` in effect at `workspace` as the reader sees it (the place's things of the kind, the last let in on
 * and not disabled there): `undefined` while not known, `null` for none.
 */
export function useInEffect(workspace: WorkspaceId, kind: ListedKind): ThingListRow | null | undefined {
	const listed = useThings(workspace, { kind });
	if (listed.kind === "loading") return undefined;
	if (listed.kind !== "ready") return null;
	return overrideStateOf(listed.rows, kind.name, NO_KINDS, NO_ACTIONS).inEffect ?? null;
}

/** No kinds to make and no actions: only what is in effect is asked of `overrideStateOf`. */
const NO_KINDS: readonly KindName[] = [];
const NO_ACTIONS = { move: false, hide: false };

/**
 * The list at `location` under `heading`, when the thing shown is the one in effect at the place as the reader sees it;
 * else one line.
 */
function InEffect({
	workspace,
	thing,
	kind,
	Line,
	list,
	heading,
	location,
}: PlaceListProps & { readonly heading: ListAt["heading"]; readonly location: PlaceLocation }) {
	const inEffect = useInEffect(workspace, kind);
	if (location.kind !== "at") return <Line line={location.kind} />;
	if (inEffect === undefined) return <Line line="reading" />;
	// A nearer thing of the kind applies here: what it gives is not this thing's to show (nor held for nothing).
	if (inEffect !== null && inEffect.thing !== thing) return <Line line="other" />;
	return list({ workspace, machine: location.machine, folder: location.folder, heading });
}
