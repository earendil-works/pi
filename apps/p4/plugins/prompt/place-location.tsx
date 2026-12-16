// Where an agent at a place works, for the prompt plugin's page parts that list what a location gives, and `PlaceList`.
// Without a session, the fallback This device at its home is taken as the reader sees This device there: none listed,
// its home isn't theirs to look at. `PlaceList` shows only under the thing in effect at the place as the reader sees
// it; under another thing, one line says a nearer one applies.

import {
	fromHome,
	type KindName,
	type SessionId,
	sessionOf,
	type ThingId,
	type ThingListRow,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { Files } from "@earendil-works/p4/v1/files";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { overrideStateOf, useErrorText, useHeld, useLocate, useThings } from "@earendil-works/p4/v1/web";
import { useConversationLocation, useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import { type ComponentType, type ReactNode, useMemo } from "react";
import type { AgentsFilesKind, SkillsKind, TemplatesKind } from "./contract.ts";
import { HOME_FOLDER } from "./listed-location.ts";

/**
 * Where an agent works: not known yet, nowhere (a session working on no machine), not the reader's to look at (no This
 * device for them there, a session's agent refused), not known for a failure (its words), or a machine and a folder
 * (`HOME_FOLDER`: its home).
 */
export type PlaceLocation =
	| { readonly kind: "reading" }
	| { readonly kind: "nowhere" }
	| { readonly kind: "denied" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "at"; readonly machine: MachineId; readonly folder: string };

const READING: PlaceLocation = { kind: "reading" };

const NOWHERE: PlaceLocation = { kind: "nowhere" };

const DENIED: PlaceLocation = { kind: "denied" };

/** Where `session`'s `conversation` (its main one when `undefined`) works now: its chosen place. */
export function useConversationHere(session: SessionId, conversation: ConversationKey | undefined): PlaceLocation {
	const location = useConversationLocation(session, conversation);
	const at = location.kind === "ready" ? location.chosen : null;
	const placed = usePlaced(at?.machine, at?.folder);
	switch (location.kind) {
		case "loading":
			return READING;
		case "unavailable":
			return DENIED;
		case "failed":
			return location;
		case "ready":
			return placed ?? NOWHERE;
	}
}

/**
 * Where a new session at `workspace` starts: the nearest Session defaults' location, else This device's home; not
 * known while the defaults failed (never This device's home for a place whose defaults name another).
 */
export function useNewSessionHere(workspace: WorkspaceId): PlaceLocation {
	const nearest = useNearestDefaults(workspace);
	// Held beside the defaults, not after them: one wave either way.
	const home = useHomeHere(workspace);
	const at = nearest.kind === "ready" ? nearest.defaults?.location : undefined;
	const placed = usePlaced(at?.machine, at?.folder);
	switch (nearest.kind) {
		case "loading":
			return READING;
		case "failed":
			return nearest;
		case "ready":
			return placed ?? home;
	}
}

/** This device at its home, as the reader sees This device at `workspace`. */
export function useHomeHere(workspace: WorkspaceId): PlaceLocation {
	const errorText = useErrorText();
	const devices = useThings(workspace, { kind: ThisDevice });
	return useMemo((): PlaceLocation => {
		switch (devices.kind) {
			case "loading":
				return READING;
			case "unavailable":
				return DENIED;
			case "failed":
				return { kind: "failed", error: errorText(devices.error) };
			case "ready": {
				// This device's thing is a machine.
				const device = devices.rows[0]?.thing as MachineId | undefined;
				return device === undefined ? DENIED : { kind: "at", machine: device, folder: HOME_FOLDER };
			}
		}
	}, [devices, errorText]);
}

/** `machine`'s `folder` as a location, one object while both stay; `undefined` without a machine. */
function usePlaced(machine: MachineId | undefined, folder: string | undefined): PlaceLocation | undefined {
	return useMemo(
		() => (machine === undefined || folder === undefined ? undefined : { kind: "at", machine, folder }),
		[machine, folder],
	);
}

/** A kind whose Settings part lists what a location gives. */
type ListedKind = typeof AgentsFilesKind | typeof SkillsKind | typeof TemplatesKind;

/** What `PlaceList` shows the list with: where, and under which heading (a session's agent, or new sessions here). */
export type ListAt = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly folder: string;
	readonly heading: "session" | "new";
};

/**
 * A line instead of the list: not known yet, nowhere, not the reader's, not known for a failure, a nearer thing
 * applies, or this thing applies nowhere here (it is not the one in effect, and none is).
 */
export type PlaceLine = "reading" | "nowhere" | "denied" | "failed" | "other" | "none";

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
	const located = useLocate({ kind: "thing", workspace, thing });
	return located.kind === "ready" && located.path.at(-1)?.kind === SessionWorkspace.name
		? sessionOf(workspace)
		: undefined;
}

/** In a session: what its main conversation's agent gets, where it works now. */
function SessionList({ session, ...props }: PlaceListProps & { readonly session: SessionId }) {
	return <InEffectList {...props} heading="session" location={useConversationHere(session, undefined)} />;
}

/** At a project or Global: what new sessions there get, where they start. */
function NewSessionsList(props: PlaceListProps) {
	return <InEffectList {...props} heading="new" location={useNewSessionHere(props.workspace)} />;
}

/**
 * The thing of `kind` in effect at `workspace` as the reader sees it (the place's things of the kind, the last let in on
 * and not disabled there): not known yet, not known for a failure (the place's list failed), or the row (`null`: none in
 * effect, or the place's list refused).
 */
export type InEffect =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: unknown }
	| { readonly kind: "ready"; readonly row: ThingListRow | null };

/** The thing of `kind` in effect at `workspace` as the reader sees it (see `InEffect`). */
export function useInEffect(workspace: WorkspaceId, kind: ListedKind): InEffect {
	const listed = useThings(workspace, { kind });
	return useMemo((): InEffect => {
		switch (listed.kind) {
			case "loading":
				return LOADING;
			// The place's list refused: nothing of the kind is in effect as the reader sees it.
			case "unavailable":
				return NONE_IN_EFFECT;
			case "failed":
				return listed;
			case "ready":
				return {
					kind: "ready",
					row: overrideStateOf(listed.rows, kind.name, NO_KINDS, NO_ACTIONS).inEffect ?? null,
				};
		}
	}, [listed, kind]);
}

const LOADING = { kind: "loading" } as const;

const NONE_IN_EFFECT = { kind: "ready", row: null } as const;

/** No kinds to make and no actions: only what is in effect is asked of `overrideStateOf`. */
const NO_KINDS: readonly KindName[] = [];
const NO_ACTIONS = { move: false, hide: false };

/**
 * The list at `location` under `heading`, when the thing shown is the one in effect at the place as the reader sees it;
 * else one line.
 */
function InEffectList({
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
	if (inEffect.kind === "loading") return <Line line="reading" />;
	if (inEffect.kind === "failed") return <Line line="failed" />;
	// A nearer thing of the kind applies here: what it gives is not this thing's to show (nor held for nothing).
	if (inEffect.row !== null && inEffect.row.thing !== thing) return <Line line="other" />;
	// None applies (this thing is disabled here, or not let in on): its list isn't what any agent here gets.
	if (inEffect.row === null) return <Line line="none" />;
	return list({ workspace, machine: location.machine, folder: location.folder, heading });
}

/**
 * Shortens a full path on `machine` to `~…` below its home (`Files`' followed `home`), for showing only; the full
 * path while the home loads, can't be read, or for a path outside it.
 */
export function useFromHome(workspace: WorkspaceId, machine: MachineId): (path: string) => string {
	const hold = useHeld(Files, { workspace, machine }, HOME);
	const home = hold.kind === "ready" && hold.held.data.home.kind === "found" ? hold.held.data.home.home : undefined;
	return (path) => (home === undefined ? undefined : fromHome(path, home)) ?? path;
}

/** What `useFromHome` reads of a machine's `Files`: its home. */
const HOME = ["home"] as const;
