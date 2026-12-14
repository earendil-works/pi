// Where the prompt plugin's composer completions look (the skills' `@` source, the prompt templates' `/` source), in
// the composer's own place only: in a session where the composer's conversation works, before a session (the start
// screen) where the session will work, as the scope says it: `null`, This device at its home; left out, where a
// session made there would work (the nearest Session defaults' location, else This device at its home). A source there
// reports what the server lists at that location (held as the person: the machine rule decides; nothing for a reader
// the machine isn't given to), kept by the switches of the kind's thing in effect at the place (none in effect:
// nothing).

import { type IdOf, idOf, type JsonValue, type WorkspaceId } from "@earendil-works/p4/v1";
import type { MentionScope, MentionWhere } from "@earendil-works/p4/v1/mentions";
import { useErrorText, useThing } from "@earendil-works/p4/v1/web";
import type { Found } from "@earendil-works/p4/v1/web/mentions";
import { type ComponentType, type ReactNode, useEffect, useMemo } from "react";
import type { SkillsKind, TemplatesKind } from "./contract.ts";
import type { LookStatus } from "./look-status.ts";
import type { Switches } from "./offered.ts";
import {
	type PlaceLocation,
	useConversationHere,
	useHomeHere,
	useInEffect,
	useNewSessionHere,
} from "./place-location.tsx";

/** A location known: a machine and a folder on it. */
export type At = Extract<PlaceLocation, { readonly kind: "at" }>;

/**
 * Where a source reports its items `I` for a query, whether more may still come, and why the search failed (`Found`'s
 * report, with the source's own items).
 */
export type Report<I> = (
	found: Pick<Found<JsonValue>, "query" | "done" | "error"> & { readonly items: readonly I[] },
) => void;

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
	const error = location.kind === "failed" ? location.error : undefined;
	useEffect(() => {
		// Not known yet: still looking (`done: false`); not known for a failure: why; nowhere to look: nothing found.
		if (location.kind !== "at") report({ query, items: [], done: location.kind !== "reading", error });
	}, [location.kind, error, query, report]);
	if (location.kind !== "at") return null;
	return <Listed {...props} at={location} />;
}

/**
 * What a source's list at a location offers: still coming, nothing (no Use on the machine: the list refused; or no
 * thing of the kind applies there), not known for a failure (its words), or the entries offered.
 */
export type Listed<E> =
	| { readonly kind: "waiting" }
	| { readonly kind: "nothing" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly entries: readonly E[] };

/**
 * What the list `hold` (its `status` and `rows` once ready) offers by `switches` (`offer` picks the entries, once per
 * list and switches): see `Listed`; a look that failed (the machine not reached) says `failed`'s words.
 */
export function useListed<R>(
	hold: { readonly kind: "loading" | "unavailable" | "ready" } | { readonly kind: "failed"; readonly error: string },
	status: LookStatus | undefined,
	rows: readonly R[] | undefined,
	switches: SwitchesInEffect,
	offer: (rows: readonly R[], switches: Switches) => readonly R[],
	failed: string,
): Listed<R> {
	return useMemo((): Listed<R> => {
		if (hold.kind === "unavailable" || switches.kind === "none") return NOTHING;
		if (hold.kind === "failed") return { kind: "failed", error: hold.error };
		if (switches.kind === "failed") return switches;
		if (status === "failed") return { kind: "failed", error: failed };
		if (rows === undefined || status !== "found" || switches.kind === "loading") return WAITING;
		return { kind: "ready", entries: offer(rows, switches.switches) };
	}, [hold, status, rows, switches, offer, failed]);
}

const NOTHING = { kind: "nothing" } as const;

const WAITING = { kind: "waiting" } as const;

/** Reports, for the source's query, what `match` takes from the entries `listed` offers (see `Listed`). */
export function useReportListed<I, E>(
	props: PlaceSourceProps<I>,
	listed: Listed<E>,
	match: (entries: readonly E[], query: string) => readonly I[],
): void {
	const { query, report } = props;
	useEffect(() => {
		switch (listed.kind) {
			case "waiting":
				return report({ query, items: [], done: false });
			case "nothing":
				return report({ query, items: [], done: true });
			case "failed":
				return report({ query, items: [], done: true, error: listed.error });
			case "ready":
				return report({ query, items: match(listed.entries, query), done: true });
		}
	}, [listed, query, report, match]);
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
 * The switches of the thing of `kind` in effect at a place as the reader sees it: not known yet, none (no thing of the
 * kind in effect there, or none of its switches given to the reader: nothing of the kind applies), not known for a
 * failure (its words), or the switches.
 */
export type SwitchesInEffect =
	| { readonly kind: "loading" }
	| { readonly kind: "none" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly switches: Switches };

/** The switches of the thing of `kind` in effect at `workspace` as the reader sees it (see `SwitchesInEffect`). */
export function useSwitchesInEffect(
	workspace: WorkspaceId,
	kind: typeof SkillsKind | typeof TemplatesKind,
): SwitchesInEffect {
	const errorText = useErrorText();
	const inEffect = useInEffect(workspace, kind);
	const row = inEffect.kind === "ready" ? inEffect.row : null;
	const thing = row === null ? undefined : idOf(kind, row);
	// Both kinds' contracts are one shape (Read gives `user` and `project`): held as the skills' for the types.
	const hold = useThing(kind as typeof SkillsKind, workspace, thing as IdOf<typeof SkillsKind> | undefined, SWITCHES);
	const held = hold.kind === "ready" ? hold.held.data : undefined;
	const failure = hold.kind === "failed" ? hold.error : undefined;
	const holding = hold.kind;
	const user = held?.user;
	const project = held?.project;
	return useMemo((): SwitchesInEffect => {
		if (inEffect.kind === "loading") return LOADING;
		if (inEffect.kind === "failed") return { kind: "failed", error: errorText(inEffect.error) };
		if (inEffect.row === null || holding === "unavailable") return NONE;
		if (failure !== undefined) return { kind: "failed", error: failure };
		if (user === undefined || project === undefined) return LOADING;
		return { kind: "ready", switches: { user, project } };
	}, [inEffect, holding, failure, user, project, errorText]);
}

/** What the thing in effect is read for: its switches (Read's). */
const SWITCHES = ["user", "project"] as const;

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;
