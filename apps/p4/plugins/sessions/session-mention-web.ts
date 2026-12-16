// Sessions on the page (target §18, "Mentions on the page"): a group of their own in the `@` list, the sessions right
// below the place a source looks in (`useSessionsHere`, Switch session's list: a session's siblings, a place's own
// sessions, so a workspace chip lists that place's), named ones the person is present in, the composer's own session
// left out. Each is labelled by its name. A bare `@` lists them newest first; a typed query only those it matches by a
// word, a prefix or a substring (`rankLabel` 50 or more), never letters merely in order, the newest first among equal
// matches. Never for cmd+K, whose Switch session lists them already. A chip of one (the generic chip) opens the
// session; dragged out, it is the session's address. Every session of the Pi needs a server search (ERNDL-1634).

import type { FacetSelf, SessionId } from "@earendil-works/p4/v1";
import { rankLabel } from "@earendil-works/p4/v1/mentions";
import { ChatBubbleIcon } from "@earendil-works/p4/v1/web";
import { mentionType, type SourceItem, type SourceProps } from "@earendil-works/p4/v1/web/mentions";
import { useEffect } from "react";
import { SessionMention, type SessionSubject } from "./contract.ts";
import { messages } from "./messages.ts";
import { type SessionHere, useSessionsHere } from "./sessions-here.ts";

/** Registers sessions on the page: a group of their own. */
export function sessionMentionPage(self: FacetSelf): void {
	mentionType(self, SessionMention, {
		title: messages.message("sessionsTitle"),
		icon: ChatBubbleIcon,
		source: SessionSource,
		open: ({ session }) => ({ kind: "target", target: { kind: "workspace", workspace: session } }),
		describe: () => messages.message("sessionMention"),
	});
}

/** The sessions below the place `scope` names matching the query, the composer's own left out; none for cmd+K. */
export function SessionSource({ query, where, scope, purpose, report }: SourceProps<SessionSubject>) {
	const lists = purpose === "insert";
	const here = useSessionsHere(lists ? scope.workspace : undefined);
	useEffect(() => {
		if (!lists) {
			report({ query, items: [], done: true });
			return;
		}
		switch (here.kind) {
			// Still loading: the list waits for it, so its group takes its place.
			case "loading":
				return report({ query, items: [], done: false });
			// The place or its list refused: nothing found.
			case "none":
				return report({ query, items: [], done: true });
			case "failed":
				return report({ query, items: [], done: true, error: here.error });
			case "ready":
				return report({ query, items: matchingSessions(here.rows, query, where.session), done: true });
		}
	}, [query, lists, here, where.session, report]);
	return null;
}

/** The lowest score a typed query lists: a substring (`rankLabel`'s 50), a word or a prefix; not letters in order. */
const MATCH_MIN = 50;

/**
 * How many items a source reports at most: the mentions plugin's bound per source (its `topItems`, not in its
 * contract).
 */
const ITEMS_MAX = 20;

/**
 * The sessions of `rows` for `query`, `own` (the composer's session) left out: every one for a bare query, else those
 * it matches by a word, a prefix or a substring; the best first, the newest first among equal matches. At most 20.
 */
export function matchingSessions(
	rows: readonly SessionHere[],
	query: string,
	own: SessionId | undefined,
): readonly SourceItem<SessionSubject>[] {
	const bare = query.trim() === "";
	const found: { readonly row: SessionHere; readonly score: number }[] = [];
	for (const row of rows) {
		if (row.session === own) continue;
		const score = rankLabel(query, row.name);
		if (bare || score >= MATCH_MIN) found.push({ row, score });
	}
	found.sort((a, b) => b.score - a.score || b.row.touchedAt - a.row.touchedAt);
	// Each score nudged below the one before it (by less than any two of `rankLabel`'s whole scores differ), so the
	// group, which orders equal scores by label, keeps this order.
	return found.slice(0, ITEMS_MAX).map(({ row: { session, name }, score }, at) => ({
		key: session,
		subject: { session },
		label: name,
		score: score - at / 1_000,
	}));
}
