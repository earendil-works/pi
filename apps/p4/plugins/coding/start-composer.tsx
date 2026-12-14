// The coding app's start (target §20; Mario, 2026-12-08: "p2 shows 'what do you want to do' and lets me type a message
// which starts a new session"; the start screen mock 2, its pickers moved under the question): one block centred in the
// main area (at most 620 px wide): the Pi mark, "What do you want to do?", and right under it, centred, each on a line
// of its own, where the session is made and where it works, in the model picker's ghost look, each truncating: Where
// (`PlacePicker`: the place it is made in, preset to the screen's place, any place at or below the rail's root, or the
// screen's place outside the app) and its machine and folder (the sessions plugin's `StartLocationPicker`, starting
// from the Defaults in effect at the chosen place, again from them when the place changes; a pick is this session's
// only). Then the first-login ask while no model reaches a new session there, and the session composer's own layout:
// the field (its draft the screen's own) and its footer with the model and thinking level (the model picker, as in a
// session: the models a new session there gets, prefilled from the nearest Defaults the person reads, else the first
// model the nearest provider offers). Nothing under it. The composer's `@` looks at the chosen place, working where the
// session would (the composer's `location`: its files there), and in the places its chips add, as a session's composer
// does; a chip naming another place moves nothing (the agent moves itself if asked). Send makes the session in the chosen place as the session
// kind's make does (the model, the privacy the Defaults there give, the location; named by the kind's title, a stand-in
// its first message replaces: `nameFromFirstMessage`), then sends the message as its first input through the new
// session's conversation, and opens the session in the app (a push: Back returns to the start), or hands it to the
// placing view's `onStarted` (another app showing it in place: `StartComposer`, `contract.web.ts`). A send made
// before the place, its Defaults and the models it gets have loaded waits for them. A failed make or send gives the
// message back to the field with its reason.

import { Heading } from "@earendil-works/elanor-react";
import { awaitWithContext, type Context, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import type { Location, ModelChoice } from "@earendil-works/p4/v1/harness";
import type { ProviderRows } from "@earendil-works/p4/v1/providers";
import { AgentConversation, type SendPart, SessionWorkspace, type WhenBusy } from "@earendil-works/p4/v1/sessions";
import { PiMark, useHeld, useLinks, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import {
	FirstLogin,
	StartLocationPicker,
	useMainConversation,
	useNearestDefaults,
} from "@earendil-works/p4/v1/web/sessions";
import { Composer } from "@earendil-works/p4/v1/web/transcript";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import styles from "./coding.module.css";
import type { StartComposerProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { PlacePicker } from "./place-picker.tsx";
import { useRailRoot } from "./rail-data.tsx";

/** A first message on its way into a session just made: its parts, the context of its send, and its outcome. */
type FirstMessage = {
	readonly session: SessionId;
	readonly parts: readonly SendPart[];
	readonly context: Context;
	readonly done: (outcome: { readonly ok: true } | { readonly ok: false; readonly error: unknown }) => void;
};

/** The place's and the conversation's holds read nothing: what the reader may do there (Make, Send). */
const NO_READ = [] as const;

/** The start composer, its Where preset to `place` (see the file's head): `StartComposer`'s implementation. */
export function StartComposerImpl({ place, onStarted }: StartComposerProps) {
	const { t } = useMessages(messages);
	// The places Where offers: at or below the rail's root; outside the app (a project's view drawn alone), at or
	// below the screen's place.
	const root = useRailRoot() ?? place;
	// Where the session is made: the screen's place until the person picks another.
	const [where, setWhere] = useState(place);
	const held = useWorkspace(where, NO_READ);
	const models = useSessionModels(where, "new");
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
	const [first, setFirst] = useState<FirstMessage | undefined>(undefined);
	// What a send starts the session with, as this render knows it: `undefined` while the place, its Defaults or the
	// models it gets still load, so a send made at once waits for them instead of being refused.
	const start =
		held.kind === "loading" || nearest.kind === "loading" || models === undefined
			? undefined
			: {
					make: held.kind === "ready" ? held.held.can.make : undefined,
					model: shownModel,
					shared: defaults?.shared !== false,
					location,
					// The Defaults failed: their privacy is unknown, so nothing is made (the message stays).
					refused: nearest.kind === "failed" ? nearest.error : undefined,
				};
	const whenKnown = useWhenKnown(start);
	// A session not made yet has no run to steer or wait for: `whenBusy` means nothing here.
	const send = async (parts: readonly SendPart[], _whenBusy: WhenBusy, context: Context) => {
		const { make, model, shared, location, refused } = await whenKnown(context);
		if (refused !== undefined) throw new Error(refused);
		if (make === undefined) throw new Error(t("cantStartHere"));
		// A session with no model could only fail its first run: the message stays, the picker is right there.
		if (model === null) throw new Error(t("chooseModelFirst"));
		const { workspace } = await make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: t("sessionName"),
				// As the session kind's make form sends them: the privacy the Defaults give, the model shown.
				input: {
					model,
					shared,
					// Left out while untouched: the server then takes the Defaults' preset, as the add sheet's make does.
					...(location === undefined ? {} : { location }),
					// The message about to be sent names the session (target §9, "A session's name").
					nameFromFirstMessage: true,
				},
			},
			context,
		);
		const outcome = await new Promise<Parameters<FirstMessage["done"]>[0]>((done) =>
			setFirst({ session: sessionOf(workspace), parts, context, done }),
		);
		if (!outcome.ok) throw outcome.error;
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
						<StartLocationPicker
							onChange={(next) => setPicked({ at: where, location: next })}
							value={shownLocation}
							workspace={where}
						/>
					)}
				</span>
			</div>
			<FirstLogin workspace={where} />
			<Composer draft={`start/${place}`} footer={footer} location={shownLocation} send={send} where={writes} />
			{first === undefined ? null : (
				<FirstSend first={first} key={first.session} onEnd={() => setFirst(undefined)} onStarted={onStarted} />
			)}
		</div>
	);
}

/**
 * `value` as the last render has it, once it is known: a call while it is `undefined` (still loading) waits until a
 * render knows it; `context`'s end ends the wait.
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
 * Sends `first` as the new session's first input once its conversation is held with Send, then opens the session (or
 * hands it to `onStarted`, given); a refusal ends it with the error (the composer gives the message back).
 */
function FirstSend({
	first,
	onEnd,
	onStarted,
}: {
	readonly first: FirstMessage;
	readonly onEnd: () => void;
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
	const sent = useRef(false);
	useEffect(() => {
		if (sender === undefined || sent.current) return;
		sent.current = true;
		sender
			// The first input of a new conversation starts its run, steering or not. Its request id only makes a retried
			// send count once: a key, never a row's id, so a random one serves.
			.submit({ parts: [...first.parts], whenBusy: "steer", requestId: crypto.randomUUID() }, first.context)
			.then(
				() => {
					first.done({ ok: true });
					if (onStarted === undefined) links.open({ kind: "workspace", workspace: first.session });
					else onStarted(first.session);
				},
				(error: unknown) => first.done({ ok: false, error }),
			)
			.finally(onEnd);
	}, [sender, first, links, onEnd, onStarted]);
	return null;
}
