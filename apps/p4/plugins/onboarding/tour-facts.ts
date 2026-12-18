// What the tour reads of the reader's real Pi (`useTourFacts`, spec §3.4): whether a model reaches new sessions, whether
// Global's Session defaults name a model a connected provider offers, whether the tour's session is live and what lives
// in it (its agent, a widget: the first one, which the make step shows), whether anyone else has a role in it (the
// share step), its project (the session's parent while that is a project, so a move by hand is followed) and the
// project's instructions. Read, never stored: each fact is the page's live answer, `undefined`
// while it is read. The step table (`steps.ts`) turns them into states.

import {
	idOf,
	NO_KIND,
	type PersonId,
	type ThingId,
	type ThingListRow,
	ThingsList,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { SheetKind } from "@earendil-works/p4/v1/bubble-wrap";
import { Project } from "@earendil-works/p4/v1/coding";
import { WidgetKind } from "@earendil-works/p4/v1/html-widgets";
import { InstructionsKind } from "@earendil-works/p4/v1/prompt";
import { type ProviderId, SessionModels } from "@earendil-works/p4/v1/providers";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { useHeld, useMe, usePeople, useWorkspace } from "@earendil-works/p4/v1/web";
import { useNearestDefaults } from "@earendil-works/p4/v1/web/sessions";
import { useMemo } from "react";
import type { FactValues } from "./steps.ts";

/** The tour's session as the page has it: none made, being read, live with its name, or gone. */
export type SessionFact =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| {
			readonly kind: "live";
			readonly session: WorkspaceId;
			readonly name: string;
			/** Where it sits: Pi, its project, or wherever a move by hand put it. */
			readonly parent: WorkspaceId;
	  }
	| { readonly kind: "gone" };

/** The session's project: none (no session, or its parent is no project), being read, or the project with its name. */
export type ProjectFact =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "in"; readonly project: WorkspaceId; readonly name: string };

/**
 * Everything the tour reads (see the file's head): the step table's facts, with the session, the first widget living in
 * it (`undefined`: none, or still read), whether the session's agent was asked anything yet and the project.
 */
export type TourFacts = FactValues & {
	readonly sessionFact: SessionFact;
	readonly widgetThing: ThingId | undefined;
	/** Whether the session's agent was asked anything: a run going or ended, or an answer (its row's summary says). */
	readonly asked: boolean;
	readonly projectFact: ProjectFact;
};

/** What the facts read of a workspace: its name, kind and parent. */
const INFO = ["info"] as const;

/** What the facts read of the session: its info, and its row's facts (whether its agent was asked). */
const SESSION_READ = ["info", "activity"] as const;

/** A things list, read by the hold so its first answer carries it. */
const LIST = ["list"] as const;

/** What the facts read of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;

/**
 * The facts at Pi `pi` (its id, as `info` gave it) for the tour's session `session` (`null`: none made). Each hold is
 * made only where its workspace exists: a session's and a project's lists wait for their ids.
 */
export function useTourFacts(pi: WorkspaceId, session: WorkspaceId | null): TourFacts {
	const providers = useProviders(pi);
	const provider = providers === undefined ? undefined : providers.length > 0;
	const nearest = useNearestDefaults(pi);
	const model = nearest.kind === "ready" ? (nearest.defaults?.model ?? null) : undefined;
	// A model of a provider since disconnected names none: the tour asks for a model anew.
	const defaultsModel =
		model === undefined || providers === undefined ? undefined : model !== null && providers.includes(model.provider);
	const sessionHold = useWorkspace(session ?? undefined, SESSION_READ);
	const sessionFact = useMemo((): SessionFact => {
		if (session === null) return NO_SESSION;
		switch (sessionHold.kind) {
			case "loading":
				return LOADING_SESSION;
			// Archived, removed or out of reach: the tour makes a new one on the person's press.
			case "unavailable":
			case "failed":
				return GONE;
			case "ready": {
				const { info } = sessionHold.held.data;
				// A present session has a parent: only Pi has none.
				return info.present && info.parent !== null
					? { kind: "live", session, name: info.name, parent: info.parent }
					: GONE;
			}
		}
	}, [session, sessionHold]);
	const live = sessionFact.kind === "live" ? sessionFact.session : undefined;
	// The sessions plugin's summary (`SessionSummary`): `idle` with no answer until the first ask.
	const summary = sessionHold.kind === "ready" ? sessionHold.held.data.activity.summary : null;
	const asked = summary !== null && (summary.run !== "idle" || summary.answeredAt !== 0);
	const sessionThings = useList(live);
	const parent = sessionFact.kind === "live" ? sessionFact.parent : undefined;
	// Pi itself is no project: no hold for it.
	const parentHold = useWorkspace(parent === pi ? undefined : parent, INFO);
	const projectFact = useMemo((): ProjectFact => {
		if (parent === undefined || parent === pi) return sessionFact.kind === "loading" ? LOADING_PROJECT : NO_PROJECT;
		switch (parentHold.kind) {
			case "loading":
				return LOADING_PROJECT;
			case "unavailable":
			case "failed":
				return NO_PROJECT;
			case "ready": {
				const { info } = parentHold.held.data;
				return info.kind === Project.name ? { kind: "in", project: info.workspace, name: info.name } : NO_PROJECT;
			}
		}
	}, [pi, parent, parentHold, sessionFact.kind]);
	const project = projectFact.kind === "in" ? projectFact.project : undefined;
	const projectThings = useList(project);
	const sessionShared = useSharedFact(pi, live);
	return useMemo((): TourFacts => {
		const atSession = sessionRead(sessionFact, sessionThings);
		const atProject = projectRead(projectFact, projectThings);
		const widgetThing = Array.isArray(sessionThings)
			? sessionThings
					.filter((row) => row.from === null)
					.map((row): ThingId | undefined => idOf(WidgetKind, row) ?? idOf(SheetKind, row))
					.find(Boolean)
			: undefined;
		return {
			provider,
			defaultsModel,
			session: sessionFact.kind === "loading" ? undefined : sessionFact.kind === "live",
			agent: atSession((rows) => rows.some((row) => row.from === null && idOf(AgentKind, row) !== undefined)),
			widget: atSession(() => widgetThing !== undefined),
			sessionShared: sessionFact.kind === "live" ? sessionShared : atSession(() => false),
			project: projectFact.kind === "loading" ? undefined : projectFact.kind === "in",
			instructions: atProject((rows) =>
				rows.some((row) => row.from === null && idOf(InstructionsKind, row) !== undefined),
			),
			sessionFact,
			widgetThing,
			asked,
			projectFact,
		};
	}, [provider, defaultsModel, sessionFact, sessionThings, asked, projectFact, projectThings, sessionShared]);
}

const NO_SESSION: SessionFact = { kind: "none" };
const LOADING_SESSION: SessionFact = { kind: "loading" };
const GONE: SessionFact = { kind: "gone" };
const NO_PROJECT: ProjectFact = { kind: "none" };
const LOADING_PROJECT: ProjectFact = { kind: "loading" };

/**
 * The providers whose models reach new sessions at `pi` (as Home's first use reads them); `undefined` while the list is
 * empty and not whole. A list that can't be read (the providers plugin off, the list failed) has none.
 */
export function useProviders(pi: WorkspaceId): readonly ProviderId[] | undefined {
	const list = useHeld(SessionModels, { workspace: pi, agents: "new" }, MODELS);
	if (list.kind === "unavailable" || list.kind === "failed") return NO_PROVIDERS;
	if (list.kind === "loading") return undefined;
	// Read on every path, as the hold reads it (a member read and never used is warned of).
	const { complete, providers } = list.held.data;
	return providers.length > 0 || complete ? providers : undefined;
}

const NO_PROVIDERS: readonly ProviderId[] = [];

/** A things list's rows as the facts take them: read, not readable (no rows), or still loading. */
type Rows = readonly ThingListRow[] | "unreadable" | undefined;

/** Every thing living in or coming down to `workspace` (none given: nothing held, `undefined`). */
function useList(workspace: WorkspaceId | undefined): Rows {
	const hold = useHeld(ThingsList, workspace === undefined ? undefined : { workspace, kind: NO_KIND, from: "" }, LIST);
	switch (hold.kind) {
		case "loading":
			return undefined;
		case "unavailable":
		case "failed":
			return "unreadable";
		case "ready":
			return hold.held.data.list.rows;
	}
}

/** A fact read off a list: `undefined` while it loads, `false` where it can't be read. */
type ListFact = (test: (rows: readonly ThingListRow[]) => boolean) => boolean | undefined;

/** The session's facts by its list: none while there is no live session, loading while either is read. */
function sessionRead(fact: SessionFact, rows: Rows): ListFact {
	return (test) => {
		if (fact.kind === "loading") return undefined;
		if (fact.kind !== "live" || rows === "unreadable") return false;
		return rows === undefined ? undefined : test(rows);
	};
}

/** The project's facts by its list (see `sessionRead`). */
function projectRead(fact: ProjectFact, rows: Rows): ListFact {
	return (test) => {
		if (fact.kind === "loading") return undefined;
		if (fact.kind !== "in" || rows === "unreadable") return false;
		return rows === undefined ? undefined : test(rows);
	};
}

/**
 * Whether `workspace` (the tour's session) has a party with a role of its
 * own there other than the reader, the owners and a session's own agents (the share step's fact); `undefined` while
 * read. Without a workspace `usePeople` is held at `pi` and its answer unused: the hook takes no "nothing yet", and Pi's
 * people list is one the page may hold anyway.
 */
function useSharedFact(pi: WorkspaceId, workspace: WorkspaceId | undefined): boolean | undefined {
	const me = useMe();
	const reader: PersonId | undefined = me?.kind === "person" ? me.person : undefined;
	const people = usePeople(workspace ?? pi);
	if (workspace === undefined) return false;
	switch (people.kind) {
		case "loading":
			return undefined;
		case "unavailable":
		case "failed":
			return false;
		case "ready":
			return people.rows.some(
				(row) =>
					row.from === null &&
					!row.owner &&
					row.party.kind !== "agent" &&
					!(row.party.kind === "person" && row.party.person === reader),
			);
	}
}
