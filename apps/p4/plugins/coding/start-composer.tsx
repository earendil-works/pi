// The coding app's start (target §20; Mario, 2026-12-08: "p2 shows 'what do you want to do' and lets me type a message
// which starts a new session"; the start screen mock 2, its pickers moved under the question): one block centred in the
// main area (at most 620 px wide): the Pi mark, "What do you want to do?", and right under it, centred, each on a line
// of its own, where the session is made and where it works, in the model picker's ghost look, each truncating: Where
// (`PlacePicker`: the place it is made in, preset to the screen's place, any place at or below the rail's root, or the
// screen's place outside the app) and its machine and folder (the sessions plugin's `LocationPicker` as a pill, starting
// from the Defaults in effect at the chosen place, again from them when the place changes; a pick is this session's
// only). Then the first-login ask while no model reaches a new session there, and the session composer's own layout:
// the field (its draft the screen's own) and its footer with the model and thinking level (the model picker, as in a
// session: the models a new session there gets, prefilled from the nearest Defaults the person reads, else the first
// model the nearest provider offers). Nothing under it. The composer's `@` looks at the chosen place, working where the
// session would (the composer's `location`: its files there), and in the places its chips add, as a session's composer
// does; a chip naming another place moves nothing (the agent moves itself if asked). Send makes the session in the
// chosen place as the session kind's make does (the model and the location; its privacy by the rule "never shared
// against any Defaults": `shared: false` when the Defaults the person reads keep sessions Private, else no `shared`,
// so the server takes the real nearest Defaults': never `shared: true`, which unreadable, refused or since changed
// Defaults would turn into sharing against them; named by the kind's title, a stand-in its first message replaces:
// `nameFromFirstMessage`), then sends the message as its first input through the new session's conversation, and opens
// the session in the app (a push: Back returns to the start), or hands it to the placing view's `onStarted` (another app
// showing it in place: `StartComposer`, `contract.web.ts`). A send made before the place, its Defaults and the models it
// gets have loaded waits for them; a place that can't be reached or makes no session for the reader (the session kind
// not among what it offers), or whose Defaults failed, refuses at once, and says why under Where. A failed make or
// send gives the message back to the field with its reason: also a new session whose agent thing or conversation is
// refused, or sends nothing for the reader, and a start screen closed before the message went. A message that failed
// after its session was made, sent again at the same place, goes into that session (one session per start, no empty
// leftovers), kept for the page's life so the screen closing keeps it; a new session is made only once that one takes
// no message from the reader (gone, archived, no longer theirs). Several sends may be on their way at once, each into
// the session it made or tried again. The implementation is keyed by its place, so a host moving it to
// another place starts it afresh.

import { Heading } from "@earendil-works/elanor-react";
import {
	awaitWithContext,
	type Context,
	type Makes,
	mayMake,
	type SessionId,
	sessionOf,
	type Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import { AgentConversation, type SendPart, SessionWorkspace, type WhenBusy } from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	type Held,
	type Hold,
	PiMark,
	plugin,
	slotOf,
	useHeld,
	useHost,
	useLinks,
	useMessages,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { ModelPicker, type SessionModelsHold, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import {
	FirstLogin,
	LocationPicker,
	type NearestDefaults,
	useMainConversation,
	useNearestDefaults,
} from "@earendil-works/p4/v1/web/sessions";
import { Composer } from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./coding.module.css";
import type { StartComposerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PlacePicker } from "./place-picker.tsx";
import { useRailRoot } from "./rail-data.tsx";

/**
 * How a first message ended: sent; not sent because its session takes no message from the reader (gone, archived, no
 * longer theirs, or held without Send); or failed with why (the session may still take it: a retry goes there).
 */
type FirstOutcome =
	| { readonly kind: "sent" }
	| { readonly kind: "gone" }
	| { readonly kind: "failed"; readonly error: unknown };

/** A first message on its way into a session just made or tried again: its parts, the context of its send, its outcome. */
type FirstMessage = {
	readonly session: SessionId;
	readonly parts: readonly SendPart[];
	readonly context: Context;
	/**
	 * Its send's request id, and its key on the page (two tries may go into one session). It only makes a retried send
	 * count once: a key, never a row's id, so a random one serves.
	 */
	readonly requestId: string;
	/** Settles the send once (a later call does nothing). */
	readonly done: (outcome: FirstOutcome) => void;
};

/**
 * The session the last first message that failed made, and the place it was made at, per start screen's place (see
 * the file's head): page state, so a start screen closed with the message in flight and opened again keeps it.
 */
const Retry = plugin("pi.coding").pageSlot<{ readonly session: SessionId; readonly at: WorkspaceId } | undefined>(
	"start-retry",
	{ initial: undefined },
);

/**
 * What a send starts the session with, as a render knows it: still loading (the place, its rights, its Defaults or the
 * models it gets), refused (the place can't be reached or makes no session for the reader, its Defaults failed), or
 * ready with the place's Make, the model shown and the location picked.
 */
type StartState =
	| { readonly kind: "waiting" }
	| { readonly kind: "refused"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly where: WorkspaceId;
			readonly make: MakeTick;
			readonly model: ModelChoice | null;
			readonly location: Location | null | undefined;
			/** The Defaults the person reads keep sessions Private. */
			readonly private: boolean;
	  };

/** What Make gives on the place's hold. */
type MakeTick = NonNullable<Held<typeof Workspace, readonly []>["can"]["make"]>;

/** The place's and the conversation's holds read nothing: what the reader may do there (Make, Send). */
const NO_READ = [] as const;

const WAITING: StartState = { kind: "waiting" };

/** The start composer, its Where preset to `place` (see the file's head): `StartComposer`'s implementation. */
export function StartComposerImpl(props: StartComposerProps) {
	// Keyed by its place: a host placing it at another place starts afresh (Where, its picks, the model), whatever the
	// host keys itself.
	return <StartComposerAt key={props.place} {...props} />;
}

/** The start composer at `place` (see `StartComposerImpl`). */
function StartComposerAt({ place, onStarted }: StartComposerProps) {
	const { t } = useMessages(messages);
	// The places Where offers: at or below the rail's root; outside the app (a project's view drawn alone), at or
	// below the screen's place.
	const root = useRailRoot() ?? place;
	// Where the session is made: the screen's place until the person picks another.
	const [where, setWhere] = useState(place);
	const held = useWorkspace(where, NO_READ);
	// What the reader may make there (Present's): a session only where it offers the session kind.
	const makes = useWatch(held.kind === "ready" ? held.held.can.present?.makes : undefined);
	const offered = useSessionModels(where, "new");
	const models = offered.kind === "ready" ? offered.rows : undefined;
	const nearest = useNearestDefaults(where);
	const defaults = nearest.kind === "ready" ? nearest.defaults : undefined;
	// Untouched, the model shows the nearest readable Defaults' one, else the first one the nearest provider offers, and
	// that is what the make sends.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const shownModel = model === undefined ? (defaults?.model ?? firstOffered(models)) : model;
	// Where it works: the location in effect at the chosen place (its Defaults') until the person picks one for this
	// session there; another place starts again from its own.
	const [picked, setPicked] = useState<{ readonly at: WorkspaceId; readonly location: Location | null }>();
	const location = picked?.at === where ? picked.location : undefined;
	// The first messages on their way, each into the session its send made or tried again (several sends may overlap).
	const [firsts, setFirsts] = useState<readonly FirstMessage[]>([]);
	const retry = slotOf(useHost(), Retry, place);
	const start = startState(held, makes, nearest, offered, t("cantStartHere"), { where, model: shownModel, location });
	const whenKnown = useWhenKnown(start.kind === "waiting" ? undefined : start);
	// A session not made yet has no run to steer or wait for: `whenBusy` means nothing here.
	const send = async (parts: readonly SendPart[], _whenBusy: WhenBusy, context: Context) => {
		// The place of this send, as the person saw it when sending.
		const asked = where;
		const known = await whenKnown(context);
		if (known.kind === "refused") throw new Error(known.error);
		// The person picked another place while this send waited for the first one's answers.
		if (known.where !== asked) throw new Error(t("cantStartHere"));
		// A session with no model could only fail its first run: the message stays, the picker is right there.
		if (known.model === null) throw new Error(t("chooseModelFirst"));
		// Tried again here: into the session the failed try made, while it takes the reader's messages.
		const tried = retry.read();
		if (tried?.at === known.where && (await deliver(tried.session, tried.at, parts, context))) return;
		const { workspace } = await known.make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: t("sessionName"),
				// As the session kind's make form sends them: the model shown, Private as the Defaults the person reads say;
				// else its privacy is the server's read of the Defaults there (never "shared" from a page that may not see
				// them all).
				input: {
					model: known.model,
					...(known.private ? { shared: false } : {}),
					// Left out while untouched: the server then takes the Defaults' preset, as the add sheet's make does.
					...(known.location === undefined ? {} : { location: known.location }),
					// The message about to be sent names the session (target §9, "A session's name").
					nameFromFirstMessage: true,
				},
			},
			context,
		);
		if (!(await deliver(sessionOf(workspace), known.where, parts, context))) throw new Error(t("firstNotSent"));
	};
	// Sends `parts` as session `session`'s first message (made at `at`), keeping the session for a retry if it fails:
	// whether it went (`false`: the session takes no message from the reader); throws why it failed.
	const deliver = async (session: SessionId, at: WorkspaceId, parts: readonly SendPart[], context: Context) => {
		const outcome = await new Promise<FirstOutcome>((settle) => {
			let settled = false;
			const first: FirstMessage = {
				session,
				parts,
				context,
				requestId: crypto.randomUUID(),
				done: (result) => {
					if (settled) return;
					settled = true;
					setFirsts((now) => now.filter((each) => each !== first));
					settle(result);
				},
			};
			setFirsts((now) => [...now, first]);
		});
		retry.set(outcome.kind === "failed" ? { session, at } : undefined);
		if (outcome.kind === "failed") throw outcome.error;
		return outcome.kind === "sent";
	};
	// The location shown: the person's pick here, else the Defaults' (`null`: This device's home).
	const shownLocation = location === undefined ? defaults?.location : location;
	const footer = (
		<ModelPicker addProvidersAt={where} models={models} onChange={setModel} value={shownModel} variant="ghost" />
	);
	// Where the composer writes: the chosen place, its completions' files where the session would work there.
	const writes = useMemo(() => ({ workspace: where }), [where]);
	return (
		<div className={styles.startComposer} data-coding-start-composer={place}>
			<div className={styles.startHead}>
				<PiMark size={52} />
				<Heading level={2}>{t("whatToDo")}</Heading>
				<span className={styles.startPlaces}>
					<PlacePicker onChange={setWhere} root={root} value={where} />
					{shownLocation === undefined ? null : (
						<LocationPicker
							look="pill"
							onChange={(next) => setPicked({ at: where, location: next })}
							value={shownLocation}
							workspace={where}
						/>
					)}
				</span>
				{/* Why no session starts at this place (Where stays, to pick another). */}
				<ErrorLine text={start.kind === "refused" ? start.error : undefined} />
			</div>
			<FirstLogin workspace={where} />
			<Composer draft={`start/${place}`} footer={footer} location={shownLocation} send={send} where={writes} />
			{firsts.map((first) => (
				<FirstSend first={first} key={first.requestId} onStarted={onStarted} />
			))}
		</div>
	);
}

/**
 * What a send at `where` starts with (see `StartState`): a place refused, failed or making no session for the reader
 * refuses at once, whatever still loads; failed Defaults refuse (their privacy and model are unknown), and so do models
 * refused or failed (nothing would answer); else it waits for what still loads.
 */
function startState(
	held: Hold<typeof Workspace, readonly []>,
	makes: Makes | undefined,
	nearest: NearestDefaults,
	offered: SessionModelsHold,
	cantStart: string,
	chosen: {
		readonly where: WorkspaceId;
		readonly model: ModelChoice | null;
		readonly location: Location | null | undefined;
	},
): StartState {
	switch (held.kind) {
		case "unavailable":
			return { kind: "refused", error: held.why ?? cantStart };
		case "failed":
			return { kind: "refused", error: held.error };
		case "loading":
			return nearest.kind === "failed" ? { kind: "refused", error: nearest.error } : WAITING;
	}
	const { make, present } = held.held.can;
	if (make === undefined || present === undefined) return { kind: "refused", error: cantStart };
	if (makes !== undefined && !mayMake(makes, SessionWorkspace)) return { kind: "refused", error: cantStart };
	if (nearest.kind === "failed") return { kind: "refused", error: nearest.error };
	// The models refused or failed: no model to answer the first message, said rather than waited for.
	if (offered.kind === "failed") return { kind: "refused", error: offered.error };
	if (offered.kind === "unavailable") return { kind: "refused", error: offered.why };
	if (makes === undefined || nearest.kind === "loading" || offered.kind === "loading") return WAITING;
	return { kind: "ready", ...chosen, make, private: nearest.defaults?.shared === false };
}

/**
 * `value` as the last commit has it, once it is known: a call while it is `undefined` (still loading) waits until a
 * commit knows it; `context`'s end ends the wait.
 */
function useWhenKnown<T>(value: T | undefined): (context: Context) => Promise<T> {
	const latest = useRef(value);
	const waiting = useRef(new Set<() => void>());
	useLayoutEffect(() => {
		latest.current = value;
		if (value !== undefined) for (const wake of [...waiting.current]) wake();
	});
	return useCallback(async (context: Context) => {
		while (latest.current === undefined) {
			const { promise, resolve } = Promise.withResolvers<void>();
			waiting.current.add(resolve);
			try {
				await awaitWithContext(promise, context);
			} finally {
				waiting.current.delete(resolve);
			}
		}
		return latest.current;
	}, []);
}

/**
 * The first model the nearest provider with models offers (rows come nearest last), as the provider lists them; `null`
 * with none (or while they load): the picker then says "Choose a model", with the way to add a model provider.
 */
function firstOffered(rows: readonly ProviderRows[] | undefined): ModelChoice | null {
	const row = rows?.findLast((each) => each.models.length > 0);
	const info = row?.models[0];
	return row === undefined || info === undefined
		? null
		: { provider: row.provider, model: info.model, thinking: "medium" };
}

/**
 * Sends `first` as the session's first input once its conversation is held with Send, then opens the session (or
 * hands it to `onStarted`, given); the session's agent thing or its conversation refused, or held without Send, ends it
 * as gone; either failed, or the start screen closing first, ends it with why (the composer gives the message back).
 */
function FirstSend({
	first,
	onStarted,
}: {
	readonly first: FirstMessage;
	readonly onStarted: StartComposerProps["onStarted"];
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// The new session's main conversation, once A answers it.
	const main = useMainConversation(first.session);
	const feed = useHeld(
		AgentConversation,
		main.kind === "ready" ? { session: first.session, conversation: main.main } : undefined,
		NO_READ,
	);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	// The session takes no message from the reader, or the words of a hold that failed (neither: the message can go, or
	// it still waits for A or the conversation).
	const gone =
		main.kind === "unavailable" || feed.kind === "unavailable" || (feed.kind === "ready" && sender === undefined);
	const failed = main.kind === "failed" ? main.error : feed.kind === "failed" ? feed.error : undefined;
	const started = useEffectEvent((session: SessionId) => {
		if (onStarted === undefined) links.open({ kind: "workspace", workspace: session });
		else onStarted(session);
	});
	useEffect(() => {
		if (gone) first.done({ kind: "gone" });
		else if (failed !== undefined) first.done({ kind: "failed", error: new Error(failed) });
	}, [gone, failed, first]);
	const sent = useRef(false);
	useEffect(() => {
		if (sender === undefined || sent.current) return;
		sent.current = true;
		sender
			// The first input of a new conversation starts its run, steering or not.
			.submit({ parts: [...first.parts], whenBusy: "steer", requestId: first.requestId }, first.context)
			.then(
				() => {
					first.done({ kind: "sent" });
					started(first.session);
				},
				(error: unknown) => first.done({ kind: "failed", error }),
			);
	}, [sender, first]);
	// The screen closing before the send answered: the message goes back to its draft with why, never lost (a send
	// under way settles first). Settled a microtask after the cleanup, unless the effect ran again meanwhile (React
	// replaying a mount runs it again in the same commit).
	const mounted = useRef(false);
	const notSent = t("firstNotSent");
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
			queueMicrotask(() => {
				if (!mounted.current) first.done({ kind: "failed", error: new Error(notSent) });
			});
		};
	}, [first, notSent]);
	return null;
}
