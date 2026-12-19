// What Coding keeps drawn on a switch between ordinary session screens. The page host decides the address;
// only the outgoing screen and the rail's selection wait for the conversation. No second session is mounted.

import { type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { AgentConversation, ConversationChoice, SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import { type AppProps, useHeld, useLinks, useLocate, useScreenId, type ViewRoute } from "@earendil-works/p4/v1/web";
import { useRoute } from "@earendil-works/p4/v1/web/kit";
import { useSessionModels } from "@earendil-works/p4/v1/web/providers";
import { useMainConversation, useSessionAgent } from "@earendil-works/p4/v1/web/sessions";
import { createContext, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type CodingRoute, codingRoute, MAIN } from "./app-route.ts";

type Page = AppProps<CodingRoute>;

type Switch = { readonly screen: string; readonly to: WorkspaceId };

/** The main transcript whose skeleton delay was spent on the outgoing screen. Only read at mount. */
export const SlowSwitch = createContext<WorkspaceId | undefined>(undefined);

// The delay of Elanor's semantic.transition.stale. Start at navigation, not at the answer to Locate.
const STALE_MS = 200;

/** Keep drawing the last committed session while the next session's first reads are outstanding. */
export function useDrawnSession(page: Page) {
	const last = useRef(page);
	const from = last.current;
	const address = useRoute();
	const screen = useScreenId();
	const links = useLinks();
	const asked = address.kind === "at" || address.kind === "target" ? address.target : undefined;
	const { focus, path, route } = page;
	const shown = focus === null ? path.at(-1)?.workspace : focus.kind === "workspace" ? focus.workspace : undefined;
	const other = asked?.kind === "workspace" && asked.workspace !== shown ? asked : undefined;
	const located = useLocate(other);
	const pending = located.kind === "loading" ? other : undefined;
	const betweenSessions = from.root === page.root && ordinary(from) && ordinary(page);
	const to =
		betweenSessions && asked?.kind === "workspace" && asked.workspace !== from.focus?.workspace
			? asked.workspace
			: undefined;
	// The arrival's replacement keeps the entry key. A different pick, Back or a new entry gets its own clock.
	const move = useMemo(() => (to === undefined ? undefined : { screen, to }), [screen, to]);
	const [answer, setAnswer] = useState<{ readonly move: Switch; readonly kind: "waiting" | "ready" | "stale" }>();
	const phase = answer?.move === move ? answer?.kind : undefined;
	const timing = phase === "ready" || phase === "stale" ? undefined : move;
	useLayoutEffect(() => {
		if (!timing) return;
		const timer = setTimeout(() => setAnswer({ move: timing, kind: "stale" }), STALE_MS);
		return () => clearTimeout(timer);
	}, [timing]);
	const admitted = move !== undefined && shown === move.to;
	// A → B → A (including Settings on A): the host can still be drawing B while resolving A. Never mount
	// the superseded B, even for one commit: doing so would report the reader present there and destroy A's draft.
	const superseded = betweenSessions && shown !== from.focus?.workspace && !admitted;
	const keep = superseded || (move !== undefined && (!admitted || timing !== undefined));
	// Don't announce a move whose holds are already in. Conversely, after a real Locate wait don't drop the
	// feedback while the arrival address is being replaced with its full path.
	useLayoutEffect(() => {
		if (!keep) last.current = page;
		else if (move && pending && !phase) setAnswer({ move, kind: "waiting" });
	});
	if (!keep) return { drawn: page, navigation: route, pending, slow: phase === "stale" ? to : undefined };
	// A hosted route calls the latest page callback even on an old route object. Never let a correction from the
	// inert session rewrite the destination. App navigation (notably Open settings) still targets the drawn place.
	const navigation: ViewRoute<CodingRoute> = {
		...INERT,
		go: (value, inner = []) =>
			links.open(from.focus!, { kind: "piece", piece: [...codingRoute.format(value), ...inner] }),
	};
	return {
		drawn: { ...from, route: INERT },
		navigation,
		// A superseding address need not name a workspace. Keep the command and input gate even without a row.
		pending: phase || superseded ? { workspace: to } : pending,
		reads: admitted ? (
			<SessionReads
				key={screen}
				session={sessionOf(move.to)}
				report={(kind) => {
					if (phase !== kind) setAnswer({ move, kind });
				}}
			/>
		) : null,
	};
}

function ordinary(page: Page) {
	return (
		page.focus?.kind === "workspace" &&
		page.path.at(-1)?.kind === SessionWorkspace.name &&
		page.route.value.kind === "main" &&
		page.route.inner.length === 0
	);
}

const INERT: ViewRoute<CodingRoute> = { value: MAIN, inner: [], go: () => {}, replace: () => {} };

const NO_READ = [] as const;

/** Share the incoming frame's reads. Presence and read marks belong to the frame. */
function SessionReads({
	session,
	report,
}: {
	readonly session: SessionId;
	readonly report: (kind: "waiting" | "ready") => void;
}) {
	const main = useMainConversation(session);
	const agent = useSessionAgent(session, NO_READ);
	// Enter has no SessionPress, and a short press can end before the provider list answers.
	// Follow the list to its models here, but never wait for them.
	useSessionModels(session, "own");
	const params = main.kind === "ready" ? { session, conversation: main.main } : undefined;
	const feed = useHeld(AgentConversation, params, NO_READ);
	const choice = useHeld(ConversationChoice, params, NO_READ);
	const refused = agent.kind === "failed" || agent.kind === "unavailable";
	const writing = feed.kind === "ready" && feed.held.can.send !== undefined;
	const waiting =
		main.kind === "loading" ||
		(main.kind === "ready" && feed.kind === "loading") ||
		(writing && (agent.kind === "loading" || choice.kind === "loading"));
	useLayoutEffect(() => report(waiting && !refused ? "waiting" : "ready"), [waiting, refused, report]);
	return null;
}
