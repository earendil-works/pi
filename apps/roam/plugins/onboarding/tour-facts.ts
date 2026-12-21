// What the tour reads of the reader's real Pi (`useTourFacts`, spec §3.4): whether a model reaches new sessions, whether
// Global's Session defaults name a model a connected provider offers, whether the tour's session is live, whether its
// agent lives in it and whether it was asked anything yet. Read, never stored: each fact is the page's live answer,
// `undefined` while it is read. The step table (`steps.ts`) turns them into states.

import { idOf, NO_KIND, type ThingListRow, ThingsList, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ProviderId, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useNearestDefaults } from "@earendil-works/pi-roam/v1/web/sessions";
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

/**
 * Everything the tour reads (see the file's head): the step table's facts, with the session and whether its agent was
 * asked anything yet.
 */
export type TourFacts = FactValues & {
	readonly sessionFact: SessionFact;
	/** Whether the session's agent was asked anything: a run going or ended, or an answer (its row's summary says). */
	readonly asked: boolean;
};

/** What the facts read of the session: its info, and its row's facts (whether its agent was asked). */
const SESSION_READ = ["info", "activity"] as const;

/** A things list, read by the hold so its first answer carries it. */
const LIST = ["list"] as const;

/** What the facts read of the models a new session's agents are offered: whether the list is whole, its providers. */
const MODELS = ["complete", "providers"] as const;

/**
 * The facts at Pi `pi` (its id, as `info` gave it) for the tour's session `session` (`null`: none made). The session's
 * list is held only once it is live.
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
	return useMemo((): TourFacts => {
		const atSession = sessionRead(sessionFact, sessionThings);
		return {
			provider,
			defaultsModel,
			session: sessionFact.kind === "loading" ? undefined : sessionFact.kind === "live",
			agent: atSession((rows) => rows.some((row) => row.from === null && idOf(AgentKind, row) !== undefined)),
			sessionFact,
			asked,
		};
	}, [provider, defaultsModel, sessionFact, sessionThings, asked]);
}

const NO_SESSION: SessionFact = { kind: "none" };
const LOADING_SESSION: SessionFact = { kind: "loading" };
const GONE: SessionFact = { kind: "gone" };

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
