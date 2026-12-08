// The coding app's start at a place (target §20; Mario, 2026-12-08: "p2 shows 'what do you want to do' and lets me type
// a message which starts a new session"): "What do you want to do?" with the place's name under it, the first-login ask
// while no model reaches a new session there, and the composer of a session not made yet (its draft the place's own).
// Under it, what the new session starts with: its model (the picker over the models a new session there gets, prefilled
// from the nearest Defaults the person reads) and its folder (the nearest Defaults', which the place's settings sheet
// changes). Send makes the session at the place as the add sheet makes one (the session kind's make with the model and
// the privacy the Defaults give, named by the kind's default until sessions are named from their first message), then
// sends the message as its first input through the new session's conversation, and opens the session in the app (a
// push: Back returns to the start). A failed make or send gives the message back to the field with its reason.

import { Button, Heading, Stack, Text } from "@earendil-works/elanor-react";
import {
	AgentConversation,
	type Context,
	MAIN_CONVERSATION,
	type ModelChoice,
	type ProviderRows,
	type SendPart,
	type SessionId,
	SessionWorkspace,
	sessionOf,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import {
	Composer,
	FirstLogin,
	FolderIcon,
	ModelPicker,
	useHeld,
	useLive,
	useMachines,
	useMessages,
	useNearestDefaults,
	useNewSessionModels,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { useContext, useEffect, useRef, useState } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SettingsOpener } from "./settings-gear.tsx";

/** A first message on its way into a session just made: its parts, the context of its send, and its outcome. */
type FirstMessage = {
	readonly session: SessionId;
	readonly parts: readonly SendPart[];
	readonly context: Context;
	readonly done: (outcome: { readonly ok: true } | { readonly ok: false; readonly error: unknown }) => void;
};

/** The start composer at `place` (see the file's head). */
export function StartComposer({ place }: { readonly place: WorkspaceId }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(place);
	const ref = held.kind === "ready" ? held.ref : undefined;
	const info = useWatch(ref?.info);
	const models = useNewSessionModels(place);
	const { defaults, known } = useNearestDefaults(place);
	const openSettings = useContext(SettingsOpener);
	// Untouched, the model shows the nearest readable Defaults' one, else the first one the nearest provider offers, and
	// that is what the make sends.
	const [model, setModel] = useState<ModelChoice | null | undefined>(undefined);
	const shownModel = model === undefined ? (defaults?.model ?? firstOffered(models)) : model;
	const [first, setFirst] = useState<FirstMessage | undefined>(undefined);
	const make = withTicks(ref, "make");
	const send = async (parts: readonly SendPart[], context: Context) => {
		if (make === undefined || !known) throw new Error(t("cantStartHere"));
		// A session with no model could only fail its first run: the message stays, the picker is right there.
		if (shownModel === null) throw new Error(t("chooseModelFirst"));
		const { workspace } = await make.makeWorkspace(
			{
				kind: SessionWorkspace.name,
				name: t("sessionName"),
				// As the session kind's make form sends them: the privacy the Defaults give, the model shown.
				input: { model: shownModel, shared: defaults?.shared !== false },
			},
			context,
		);
		const outcome = await new Promise<Parameters<FirstMessage["done"]>[0]>((done) =>
			setFirst({ session: sessionOf(workspace), parts, context, done }),
		);
		if (!outcome.ok) throw outcome.error;
	};
	const footer = (
		<span className={styles.startFooter}>
			<ModelPicker addProvidersAt={place} models={models} onChange={setModel} value={shownModel} variant="ghost" />
			{defaults === undefined ? null : (
				<Button
					data-coding-start-folder=""
					density="compact"
					hierarchy="tertiary"
					iconStart={<FolderIcon />}
					onClick={() => openSettings(DEFAULTS_SECTION)}
				>
					<WhereItWorks location={defaults.location} workspace={place} />
				</Button>
			)}
		</span>
	);
	return (
		<div className={styles.startComposer} data-coding-start-composer={place}>
			<Stack gap="xSmall">
				<Heading level={2}>{t("whatToDo")}</Heading>
				<Text className={styles.quiet}>{info?.name ?? ""}</Text>
			</Stack>
			<FirstLogin workspace={place} />
			{/* The composer's own inset taken back: its field starts where the heading does. */}
			<div className={styles.startField}>
				<Composer draft={`start/${place}`} footer={footer} send={send} where={{ workspace: place }} />
			</div>
			{first === undefined ? null : (
				<FirstSend first={first} key={first.session} onEnd={() => setFirst(undefined)} />
			)}
		</div>
	);
}

/** The Model and folder section of the settings sheet (the session Defaults' form), as the sessions plugin names it. */
const DEFAULTS_SECTION = "p4.sessions.defaults";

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

/** Where a new session works, in plain words: its folder and machine, or a new folder for each on this device. */
function WhereItWorks({
	location,
	workspace,
}: {
	readonly location: { readonly machine: string; readonly folder: string } | null;
	readonly workspace: WorkspaceId;
}) {
	const { t } = useMessages(messages);
	const machines = useMachines(workspace);
	if (location === null) return <>{t("newFolderEach")}</>;
	const machine = machines?.find((row) => row.machine === location.machine)?.name ?? location.machine;
	return <>{t("folderOn", location.folder, machine)}</>;
}

/**
 * Sends `first` as the new session's first input once its conversation is held with Send, then opens the session; a
 * refusal ends it with the error (the composer gives the message back).
 */
function FirstSend({ first, onEnd }: { readonly first: FirstMessage; readonly onEnd: () => void }) {
	const host = useViewHost();
	const live = useLive(useHeld(AgentConversation, { session: first.session, conversation: MAIN_CONVERSATION }));
	const sender = withTicks(live, "send");
	const sent = useRef(false);
	useEffect(() => {
		if (sender === undefined || sent.current) return;
		sent.current = true;
		sender
			.submit({ parts: [...first.parts], requestId: crypto.randomUUID() }, first.context)
			.then(
				() => {
					first.done({ ok: true });
					host.openTarget({ kind: "workspace", workspace: first.session });
				},
				(error: unknown) => first.done({ ok: false, error }),
			)
			.finally(onEnd);
	}, [sender, first, host, onEnd]);
	return null;
}
