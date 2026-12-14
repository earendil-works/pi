// Where the prompt plugin's composer completions look (the skills' `@` source, the prompt templates' `/` source), in
// the composer's own place only: in a session where the composer's conversation works, before a session (the start
// screen) where the session will work, as the scope says it: `null`, This device at its home; left out, where a
// session made there would work (the nearest Session defaults' location, else This device at its home). A source there
// reports what the server lists at that location (held as the person: the machine rule decides; nothing for a reader
// the machine isn't given to), kept by the switches of the kind's thing in effect at the place (none in effect:
// nothing).

import { type Contract, type IdOf, idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { type Hold, useThing } from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, useEffect } from "react";
import type { SkillsKind, TemplatesKind } from "./contract.ts";
import type { Switches } from "./offered.ts";
import {
	type PlaceLocation,
	useConversationHere,
	useHomeHere,
	useInEffect,
	useNewSessionHere,
} from "./place-location.tsx";
import { useSwitches } from "./switches-form.tsx";

/** A location known: a machine and a folder on it. */
export type At = Extract<PlaceLocation, { readonly kind: "at" }>;

/** Where a source reports its items `I` for a query, and whether more may still come. */
export type Report<I> = (found: {
	readonly query: string;
	readonly items: readonly I[];
	readonly done: boolean;
}) => void;

/** What a source of the composer's completions is rendered with: the query, where the composer is, its place. */
export type PlaceSourceProps<I> = {
	readonly query: string;
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly report: Report<I>;
};

/** What a source's list at a location is rendered with: the source's props and the location. */
export type ListedProps<I> = PlaceSourceProps<I> & { readonly at: At };

/**
 * A source looking where an agent of the composer works (see the file's head): `Listed` renders its list once the
 * location is known; nothing found where there is none.
 */
export function LocatedSource<I>(props: PlaceSourceProps<I> & { readonly Listed: ComponentType<ListedProps<I>> }) {
	return (
		<AgentLocation scope={props.scope} where={props.where}>
			{(location) => <Located {...props} location={location} />}
		</AgentLocation>
	);
}

/** A source that looks nowhere: nothing found. */
export function NothingFound<I>(props: { readonly query: string; readonly report: Report<I> }) {
	const { query, report } = props;
	useEffect(() => {
		report({ query, items: [], done: true });
	}, [query, report]);
	return null;
}

/** The list at `location`, once it is known. */
function Located<I>(
	props: PlaceSourceProps<I> & { readonly Listed: ComponentType<ListedProps<I>>; readonly location: PlaceLocation },
) {
	const { location, query, report, Listed } = props;
	useEffect(() => {
		// Not known yet: still looking (`done: false`); nowhere to look: nothing found.
		if (location.kind !== "at") report({ query, items: [], done: location.kind !== "reading" });
	}, [location.kind, query, report]);
	if (location.kind !== "at") return null;
	return <Listed {...props} at={location} />;
}

/** What a server list at a location says: not read yet, failed, or found (`F`). */
type ListState<F> = { readonly kind: "reading" } | { readonly kind: "failed" } | F;

/**
 * Whether the list at a location is not the reader's to read (no Use on the machine: refused, denied, withdrawn) or
 * can't be held: nothing is found there.
 */
export function refused(hold: { readonly kind: Hold<Contract>["kind"] }): boolean {
	return hold.kind === "unavailable" || hold.kind === "failed";
}

/**
 * Reports, for the source's query, what `match` takes from the list `found` (kept by `switches`): nothing once it is
 * `refused` or failed, or no thing is in effect; still looking until both are in.
 */
export function useReportListed<I, F extends { readonly kind: "found" }>(
	props: PlaceSourceProps<I>,
	refused: boolean,
	found: ListState<F> | undefined,
	switches: Switches | null | undefined,
	match: (found: F, switches: Switches, query: string) => readonly I[],
): void {
	const { query, report } = props;
	useEffect(() => {
		if (refused || switches === null || found?.kind === "failed") report({ query, items: [], done: true });
		else if (found === undefined || !isFound(found) || switches === undefined)
			report({ query, items: [], done: false });
		else report({ query, items: match(found, switches, query), done: true });
	}, [refused, found, switches, query, report, match]);
}

/** Whether a list has been found. */
function isFound<F extends { readonly kind: "found" }>(state: ListState<F>): state is F {
	return state.kind === "found";
}

/** What `AgentLocation` takes: where the composer is, the place it looks in, and what it renders with the location. */
type AgentLocationProps = {
	readonly where: MentionWhere;
	readonly scope: MentionScope;
	readonly children: (location: PlaceLocation) => ReactNode;
};

/** Renders `children` with where an agent of the composer at `where` works, looking in `scope` (the file's head). */
function AgentLocation(props: AgentLocationProps) {
	const { where, scope, children } = props;
	if (where.session !== undefined) return <SessionScope {...props} />;
	if (scope.location === null) return <HomeScope {...props} />;
	if (scope.location === undefined) return <NewSessionScope {...props} />;
	return children({ kind: "at", ...scope.location });
}

/** In a session: where the composer's conversation works. */
function SessionScope({ where, children }: AgentLocationProps) {
	// `AgentLocation` renders it only inside a session.
	return children(useConversationHere(where.session!, where.conversation));
}

/** Before a session, at This device's home. */
function HomeScope({ scope, children }: AgentLocationProps) {
	return children(useHomeHere(scope.workspace));
}

/** Before a session, where a session made at the scope's workspace would work. */
function NewSessionScope({ scope, children }: AgentLocationProps) {
	return children(useNewSessionHere(scope.workspace));
}

/**
 * The switches of the thing of `kind` in effect at `workspace` as the reader sees it: `undefined` while not known,
 * `null` with none in effect (nothing of the kind applies there).
 */
export function useSwitchesInEffect(
	workspace: WorkspaceId,
	kind: typeof SkillsKind | typeof TemplatesKind,
): Switches | null | undefined {
	const row = useInEffect(workspace, kind);
	const thing = row === undefined || row === null ? undefined : idOf(kind, row);
	// Both kinds' contracts are one shape (Read gives `user` and `project`): held as the skills' for the types.
	const hold = useThing(kind as typeof SkillsKind, workspace, thing as IdOf<typeof SkillsKind> | undefined, NO_READ);
	const switches = useSwitches(hold.kind === "ready" ? hold.held.can.read : undefined);
	return row === null ? null : switches;
}

/** The thing's hold reads no member: its switches are watched through Read. */
const NO_READ = [] as const;
