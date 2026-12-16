// The coding app's start composer (target §20): "What do you want to do?"; Send makes a new session in the chosen place
// and sends the message as its first input.
//
// Its privacy follows "never shared against any Defaults": `shared: false` when the Defaults the person reads keep
// sessions Private, else no `shared`, so the server takes the real nearest Defaults'. Never `shared: true`: unreadable,
// refused or since changed Defaults would turn it into sharing against them.
//
// One session per start, no empty leftovers: a message that failed after its session was made, sent again at the same
// place, goes into that session (kept for the page's life, so the screen closing keeps it); a new one is made only once
// that one takes no message from the reader. Several sends may be on their way at once. A chip naming another place
// moves nothing (the agent moves itself if asked). Keyed by its place, so a host moving it to another place starts it
// afresh.
//
// It is a drop zone (`AttachDrop`) from its mark to its field, as a session's conversation is. Files attach before the
// first send as pending chips, nothing uploaded while the place or the location may still change; once the session is
// made and its conversation held with Send, they upload into the new session's uploads folder (`FilesAtSend`) and the
// message goes with them. Their failing fails the first message as any failure after the make.
//
// With no model to start with, the person still types: Send keeps the message and only then shows the first-login ask
// (`FirstLogin`), as a card above the composer, to sign in and send again.

import { Heading, Notice } from "@earendil-works/elanor-react";
import {
	awaitWithContext,
	type Context,
	type Makes,
	mayMake,
	type SessionId,
	sessionOf,
	type Workspace,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import type { Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import {
	AgentConversation,
	type LocationChoice,
	type LocationChoiceOrNull,
	type SendPart,
	SessionWorkspace,
	type WhenBusy,
} from "@earendil-works/p4/v1/sessions";
import {
	ErrorLine,
	type Held,
	type Hold,
	PiMark,
	plugin,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	usePageSlot,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import {
	ModelCommands,
	ModelPicker,
	type SessionModelsHold,
	useSessionModels,
} from "@earendil-works/p4/v1/web/providers";
import {
	FirstLogin,
	MakeDefaultCommand,
	type NearestDefaults,
	useMainConversation,
	useNearestDefaults,
	useSessionAgent,
} from "@earendil-works/p4/v1/web/sessions";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type FilesAtSend,
	TranscriptColumn,
} from "@earendil-works/p4/v1/web/transcript";
import {
	type RefObject,
	useCallback,
	useEffect,
	useEffectEvent,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import styles from "./coding.module.css";
import type { StartComposerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { useRailRoot, useStartPlace } from "./rail-data.tsx";
import { type StartLocation, type StartPicks, StartWhere } from "./start-where.tsx";

/**
 * How a first message ended: sent; not sent because its session takes no message from the reader (gone, archived, no
 * longer theirs, or held without Send); or failed with why (the session may still take it: a retry goes there).
 */
type FirstOutcome =
	| { readonly kind: "sent" }
	| { readonly kind: "gone" }
	| { readonly kind: "failed"; readonly error: unknown };

/**
 * A first message on its way into a session just made or tried again: its parts (or its files still to upload, which
 * answer them), the context of its send, its outcome. Its send owns it from the press: the screen closing before its
 * submit is out ends it (`deliver`); once out, the submit's own outcome decides.
 */
type FirstMessage = {
	readonly session: SessionId;
	readonly parts: readonly SendPart[];
	readonly files: FilesAtSend | undefined;
	/** Its send's context, ended too when the screen closes before the submit is out. */
	readonly context: Context;
	/**
	 * Its send's request id, and its key on the page (two tries may go into one session). It only makes a retried send
	 * count once: a key, never a row's id, so a random one serves.
	 */
	readonly requestId: string;
	/** Settles the send once (a later call does nothing). */
	readonly done: (outcome: FirstOutcome) => void;
	/** Where it is in its life (`FirstStage`). */
	readonly stage: () => FirstStage;
	/** Moves it from queued to begun, answering whether it did: a remount of its sender never begins it again. */
	readonly begin: () => boolean;
	/** Marks its submit as out: from then only the submit's outcome settles it. */
	readonly markOut: () => void;
	/** Whether the screen it was sent from still shows: only then does the session open. */
	readonly shown: () => boolean;
};

/**
 * A first message's life, only forward: queued (its sender not mounted yet), begun (its files uploading or its
 * conversation awaited), out (its submit sent: only its outcome settles it), settled (a send settled while its files
 * uploaded, the screen closed, never goes).
 */
type FirstStage = "queued" | "begun" | "out" | "settled";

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
			readonly location: LocationChoiceOrNull | undefined;
			/** The Defaults the person reads keep sessions Private. */
			readonly private: boolean;
			/**
			 * The session a failed first message made here, which the send goes into (one session per start): its
			 * location the one above.
			 */
			readonly kept: SessionId | undefined;
	  };

/**
 * The session a failed first message made at the chosen place, kept for the next send (see the file's head): none,
 * its location loading, ready (shown read only: the next send goes there, a session made in its stead too), or its
 * read failed. A kept session known gone is let go (the picker comes back).
 */
type Kept =
	| { readonly kind: "none" }
	| { readonly kind: "loading" }
	| { readonly kind: "ready"; readonly session: SessionId; readonly location: Location | null }
	| { readonly kind: "failed"; readonly error: string };

/** How the kept session's agent thing reads (`KeptRead`'s report), for `session`. */
type KeptReport = {
	readonly session: SessionId;
	readonly read:
		| { readonly kind: "loading" }
		| { readonly kind: "ready"; readonly location: Location | null }
		| { readonly kind: "gone" }
		| { readonly kind: "failed"; readonly error: string };
};

const NO_KEPT: Kept = { kind: "none" };

const KEPT_LOADING: Kept = { kind: "loading" };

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
	// The rail selects where the session will be made.
	useStartPlace(where);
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
	const [picked, setPicked] = useState<{ readonly at: WorkspaceId; readonly location: LocationChoice }>();
	const location = picked?.at === where ? picked.location : undefined;
	// The first messages on their way, each into the session its send made or tried again (several sends may overlap).
	const [firsts, setFirsts] = useState<readonly FirstMessage[]>([]);
	// The session a failed first message made here, which the next send goes into (its location shown, read only).
	const [tried, setTried] = usePageSlot(Retry, place);
	const keptSession = tried?.at === where ? tried.session : undefined;
	const [keptReport, setKeptReport] = useState<KeptReport>();
	const kept = keptOf(keptSession, keptReport);
	// Known gone: let go, so the picker comes back and the next send makes a session where it shows.
	const gone = keptReport?.session === keptSession && keptReport?.read.kind === "gone" ? keptSession : undefined;
	useEffect(() => {
		if (gone !== undefined) setTried((now) => (now?.session === gone ? undefined : now));
	}, [gone, setTried]);
	// Whether a send found no model: the first-login ask shows from then on.
	const [askedModel, setAskedModel] = useState(false);
	const screen = useScreen();
	const start = startState(held, makes, nearest, offered, kept, t("cantStartHere"), {
		where,
		model: shownModel,
		location,
	});
	const whenKnown = useWhenKnown(start.kind === "waiting" ? undefined : start);
	// A session not made yet has no run to steer or wait for: `whenBusy` means nothing here.
	const send = async (parts: readonly SendPart[], _whenBusy: WhenBusy, context: Context, files?: FilesAtSend) => {
		// The place of this send, as the person saw it when sending; the screen it was sent from.
		const asked = where;
		const closing = screen.current.signal;
		// Closing the screen ends the wait (nothing was made yet): the message goes back with why.
		const known = await whenKnown(withAbortSignal(closing, context)).catch((error: unknown) => {
			throw closing.aborted ? new Error(t("startClosed")) : error;
		});
		if (known.kind === "refused") throw new Error(known.error);
		// The person picked another place while this send waited for the first one's answers.
		if (known.where !== asked) throw new Error(t("cantStartHere"));
		// A session with no model could only fail its first run: the message stays, the first-login ask shows.
		if (known.model === null) {
			setAskedModel(true);
			throw new Error(t("chooseModelFirst"));
		}
		// Tried again here: into the session the failed try made, while it takes the reader's messages; else a session
		// is made where the screen shows (the kept one's location while it was kept).
		if (known.kept !== undefined && (await deliver(known.kept, known.where, parts, files, closing, context))) return;
		const { workspace } = await known.make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: t("sessionName"),
				// As the session kind's make form sends them: the model shown, Private as the Defaults the person reads
				// say; else its privacy is the server's read of the Defaults there (never "shared" from a page that may not
				// see them all).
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
		// A make answering after the screen closed: kept for the retry (`deliver`), the message back with why.
		if (!(await deliver(sessionOf(workspace), known.where, parts, files, closing, context)))
			throw new Error(t("firstNotSent"));
	};
	// Sends `parts` as session `session`'s first message (made at `at`), keeping the session for a retry if it fails:
	// whether it went (`false`: the session takes no message from the reader); throws why it failed. The screen closing
	// (`closing`) before its submit is out ends it as failed.
	const deliver = async (
		session: SessionId,
		at: WorkspaceId,
		parts: readonly SendPart[],
		files: FilesAtSend | undefined,
		closing: AbortSignal,
		context: Context,
	) => {
		const notSent = () => new Error(t("firstNotSent"));
		if (closing.aborted) {
			setTried({ session, at });
			throw notSent();
		}
		// Ends its upload and its wait for the conversation when the screen closes first, or once it ended unsent (its
		// session gone: no upload goes on into it while another is made).
		const waits = new AbortController();
		let stage: FirstStage = "queued";
		const outcome = await new Promise<FirstOutcome>((settle) => {
			const close = () => {
				if (stage === "out") return;
				waits.abort();
				first.done({ kind: "failed", error: notSent() });
			};
			const first: FirstMessage = {
				session,
				parts,
				files,
				context: withAbortSignal(waits.signal, context),
				requestId: crypto.randomUUID(),
				done: (result) => {
					if (stage === "settled") return;
					stage = "settled";
					if (result.kind !== "sent") waits.abort();
					closing.removeEventListener("abort", close);
					setFirsts((now) => now.filter((each) => each !== first));
					settle(result);
				},
				stage: () => stage,
				begin: () => {
					if (stage !== "queued") return false;
					stage = "begun";
					return true;
				},
				markOut: () => {
					stage = "out";
				},
				shown: () => !closing.aborted,
			};
			closing.addEventListener("abort", close, { once: true });
			setFirsts((now) => [...now, first]);
		});
		setTried(outcome.kind === "failed" ? { session, at } : undefined);
		if (outcome.kind === "failed") throw outcome.error;
		return outcome.kind === "sent";
	};
	// The location shown: the person's pick here, else the Defaults' (`null`: a scratch folder on This device).
	const shownLocation = location === undefined ? defaults?.location : location;
	// The folder the completions read there: a scratch folder has none yet (`null`: This device's home).
	const shownFolder =
		shownLocation?.kind === "folder" ? shownLocation.location : shownLocation === undefined ? undefined : null;
	// Where it works, in the sentence: the kept session's location read only; else, once known, the place's default (a
	// pick the same as it too) or the person's pick.
	const sentenceLocation: StartLocation | undefined =
		kept.kind === "ready"
			? { kind: "kept", value: kept.location }
			: kept.kind !== "none" || shownLocation === undefined
				? undefined
				: location === undefined || sameChoice(location, defaults?.location ?? null)
					? { kind: "default", value: shownLocation }
					: { kind: "picked", value: shownLocation, preset: defaults?.location ?? null };
	// A place picked starts at its default location; a folder instead of a project is one at the rail's root.
	const picks = useMemo<StartPicks>(
		() => ({
			onWhere: (place) => {
				setWhere(place);
				setPicked(undefined);
			},
			onLocation: (choice) => setPicked({ at: where, location: choice }),
			onDefault: () => setPicked(undefined),
			onFolder: (choice) => {
				setWhere(root);
				setPicked({ at: root, location: choice });
			},
		}),
		[where, root],
	);
	// Away from where the screen starts over (the rail's root, its Defaults' location): the sentence's × puts both back.
	const reset =
		where === root && sentenceLocation?.kind !== "picked"
			? undefined
			: () => {
					setWhere(root);
					setPicked(undefined);
				};
	const footer = (
		<ModelPicker addProvidersAt={where} models={models} onChange={setModel} value={shownModel} variant="ghost" />
	);
	// Where the composer writes: the chosen place, its completions' files where the session would work there.
	const writes = useMemo(() => ({ workspace: where }), [where]);
	// The composer's handle, for files dropped anywhere on the block.
	const composer = useRef<ComposerHandle>(null);
	const keptWords = t("sendsIntoKept");
	// While a session made by a failed first message is kept for the retry: a state above the field, a warning without
	// a × (the composer's `header`).
	const keptReady = kept.kind === "ready";
	const header = useMemo(
		() =>
			keptReady ? (
				<Notice.Root data-composer-state="" live semantic="warning">
					<Notice.Icon />
					<Notice.Title>{keptWords}</Notice.Title>
				</Notice.Root>
			) : undefined,
		[keptReady, keptWords],
	);
	return (
		<>
			<AttachDrop to={composer}>
				<TranscriptColumn>
					<div className={styles.startComposer} data-coding-start-composer={place}>
						<ModelCommands models={models} onChange={setModel} value={shownModel ?? null} />
						<MakeDefaultCommand models={models} value={shownModel} workspace={where} />
						<div className={styles.startHead}>
							{/* 52px: the start screen's placement counts it (`coding.module.css`, `.startPlace`). */}
							<PiMark size={52} />
							<Heading level={2}>{t("whatToDo")}</Heading>
							{/* One sentence, "Work in <folder>" or "Work on <place> in <folder>", wrapping between its parts. */}
							<span className={styles.startPlaces} data-coding-start-places="">
								<StartWhere
									location={sentenceLocation}
									onReset={reset}
									picks={picks}
									root={root}
									where={where}
								/>
								{keptSession === undefined ? null : <KeptRead onReport={setKeptReport} session={keptSession} />}
							</span>
							{/* Why no session starts at this place (Where stays, to pick another). */}
							<ErrorLine text={start.kind === "refused" ? start.error : undefined} />
						</div>
						{askedModel ? (
							<div className={styles.startLogin} data-coding-start-login="">
								<FirstLogin workspace={where} />
							</div>
						) : null}
						<Composer
							draft={`start/${place}`}
							footer={footer}
							header={header}
							location={kept.kind === "ready" ? kept.location : shownFolder}
							ref={composer}
							send={send}
							where={writes}
						/>
					</div>
				</TranscriptColumn>
			</AttachDrop>
			{/* Outside the composer's tokens' subtree: a reload of their plugin never remounts a send under way. */}
			{firsts.map((first) => (
				<FirstSend first={first} key={first.requestId} onStarted={onStarted} />
			))}
		</>
	);
}

/** What `kept` (the slot's session here) is, by `report` (`KeptRead`'s, for that session only). */
function keptOf(kept: SessionId | undefined, report: KeptReport | undefined): Kept {
	if (kept === undefined) return NO_KEPT;
	if (report?.session !== kept) return KEPT_LOADING;
	switch (report.read.kind) {
		case "ready":
			return { kind: "ready", session: kept, location: report.read.location };
		case "failed":
			return { kind: "failed", error: report.read.error };
		// Gone: let go by the effect at the owner, loading until then.
		case "gone":
		case "loading":
			return KEPT_LOADING;
	}
}

/** Whether location choices `a` and `b` are the same (`null`: a scratch folder on This device), field by field. */
function sameChoice(a: LocationChoiceOrNull, b: LocationChoiceOrNull): boolean {
	if (a === null || b === null) return a === b;
	if (a.kind === "scratch") return b.kind === "scratch" && a.machine === b.machine;
	return b.kind === "folder" && a.location.machine === b.location.machine && a.location.folder === b.location.folder;
}

/** The screen's life, one controller per mount: aborted once it closes (see `deliver`). */
function useScreen(): RefObject<AbortController> {
	const screen = useRef(BEFORE_MOUNT);
	useEffect(() => {
		const open = new AbortController();
		screen.current = open;
		return () => open.abort();
	}, []);
	return screen;
}

/** What the screen is before its first commit: never aborted (no send starts before it). */
const BEFORE_MOUNT = new AbortController();

/** Reads where the kept session `session` works, reporting how its agent thing reads to `onReport`. */
function KeptRead({
	session,
	onReport,
}: {
	readonly session: SessionId;
	readonly onReport: (report: KeptReport) => void;
}) {
	const agent = useSessionAgent(session, LOCATION);
	const kind = agent.kind;
	const location = agent.kind === "ready" ? agent.held.data.location : undefined;
	const error = agent.kind === "failed" ? agent.error : undefined;
	useEffect(() => {
		switch (kind) {
			case "unavailable":
				return onReport({ session, read: { kind: "gone" } });
			case "loading":
				return onReport({ session, read: { kind: "loading" } });
			// `error` and `location` are read for these kinds just above: the effect takes them as plain values.
			case "failed":
				return onReport({ session, read: { kind: "failed", error: error as string } });
			case "ready":
				return onReport({ session, read: { kind: "ready", location: location as Location | null } });
		}
	}, [session, kind, location, error, onReport]);
	return null;
}

/** What the kept session's agent thing is read for. */
const LOCATION = ["location"] as const;

/**
 * What a send at `where` starts with (see `StartState`): a place refused, failed or making no session for the reader
 * refuses at once, whatever still loads; failed Defaults refuse (their privacy and model are unknown), and so do models
 * refused or failed (nothing would answer), and a kept session whose read failed; else it waits for what still loads
 * (a kept session's location too: never a send to a location not shown).
 */
function startState(
	held: Hold<typeof Workspace, readonly []>,
	makes: Makes | undefined,
	nearest: NearestDefaults,
	offered: SessionModelsHold,
	kept: Kept,
	cantStart: string,
	chosen: {
		readonly where: WorkspaceId;
		readonly model: ModelChoice | null;
		readonly location: LocationChoiceOrNull | undefined;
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
	if (kept.kind === "failed") return { kind: "refused", error: kept.error };
	if (makes === undefined || nearest.kind === "loading" || offered.kind === "loading" || kept.kind === "loading")
		return WAITING;
	// A session made in the kept one's stead works in its folder (none: the first choice).
	const at =
		kept.kind === "ready"
			? {
					kept: kept.session,
					location: kept.location === null ? null : ({ kind: "folder", location: kept.location } as const),
				}
			: { kept: undefined };
	return { kind: "ready", ...chosen, ...at, make, private: nearest.defaults?.shared === false };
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
 * hands it to `onStarted`, given) while its screen still shows; the session's agent thing or its conversation refused,
 * or held without Send, ends it as gone; either failed ends it with why (the composer gives the message back). The
 * screen closing is its send's to handle (`deliver`).
 */
function FirstSend({
	first,
	onStarted,
}: {
	readonly first: FirstMessage;
	readonly onStarted: StartComposerProps["onStarted"];
}) {
	const links = useLinks();
	// The new session's main conversation, once A answers it.
	const main = useMainConversation(first.session);
	const feed = useHeld(
		AgentConversation,
		main.kind === "ready" ? { session: first.session, conversation: main.main } : undefined,
		NO_READ,
	);
	const sender = feed.kind === "ready" ? feed.held.can.send : undefined;
	// Its submit's call keeps the conversation held until it answers, the screen closed or not.
	const { overlap } = useAction(feed.kind === "ready" ? feed.held : undefined);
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
		// A submit out is settled by its own outcome alone.
		if (first.stage() === "out") return;
		if (gone) first.done({ kind: "gone" });
		else if (failed !== undefined) first.done({ kind: "failed", error: new Error(failed) });
	}, [gone, failed, first]);
	const conversation = main.kind === "ready" ? main.main : undefined;
	useEffect(() => {
		if (sender === undefined || conversation === undefined || !first.begin()) return;
		const go = async () => {
			const { session, files, context } = first;
			// Its files upload where the session's conversation works, then the message goes with them.
			const parts =
				files === undefined
					? first.parts
					: await files.upload({ workspace: session, session, conversation }, context);
			// Settled meanwhile (the screen closed while the files uploaded): its message is back in the draft.
			if (first.stage() === "settled") return;
			first.markOut();
			// The first input of a new conversation starts its run, steering or not; out, nothing of the send's ends it.
			const result = await overlap((ctx) =>
				sender.submit({ parts: [...parts], whenBusy: "steer", requestId: first.requestId }, ctx),
			);
			if (result.kind === "failed") return first.done({ kind: "failed", error: new Error(result.error) });
			first.done({ kind: "sent" });
			if (first.shown()) started(session);
		};
		go().catch((error: unknown) => first.done({ kind: "failed", error }));
	}, [sender, conversation, first, overlap]);
	return null;
}
