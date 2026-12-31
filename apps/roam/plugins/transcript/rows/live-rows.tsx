// The live tail's rows besides the streaming answer: a queued input, a run ended without an answer, a failed answer.

import { Notice } from "@earendil-works/elanor-react";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { drawnInput, inputAuthor, type SentMention } from "@earendil-works/pi-roam/v1/harness";
import {
	ArrowUpwardIcon,
	type AssistantMessage,
	CloseIcon,
	EditIcon,
	type EntryRecord,
	useAction,
	useMe,
	useMessages,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentProps, use } from "react";
import { saidValue } from "../chips.tsx";
import { imagesOf, saidOf, textOf } from "../content.ts";
import { EntryRenderers } from "../contract.web.ts";
import { conversationDraft, useDraftStore } from "../draft.ts";
import { type QueuedInput, showsQueuedInput } from "../live-store.ts";
import { useMessageLabels } from "../message-labels.ts";
import { messages } from "../messages.ts";
import { SendersContext, SOMEONE, sameAuthor, senderOf } from "../senders.ts";
import { type TranscriptShared, useLiveSelection, useLiveSlice, useTranscript } from "../transcript-context.ts";
import { DrawnBody } from "./entry-row.tsx";
import { Images } from "./images.tsx";
import styles from "./rows.module.css";
import { type MessageAction, UserMessage } from "./user-row.tsx";

/**
 * Queued input `item`, while it is queued, by its sender: faded, no time; the last of a run queued the same way by one
 * sender carries the run's note (steer or follow-up). The reader's own, with Send, has Edit and Cancel (`OwnQueued`).
 */
export function QueuedRow({ item }: { readonly item: number }) {
	const labels = useMessageLabels();
	const senders = use(SendersContext);
	const { withdraw, sendNow } = useTranscript();
	const me = useMe();
	const renderers = useRegistry(EntryRenderers);
	// Its own input and whether it shares the next one's note, each selected: another input queued or taken back
	// renders this row only when that changes what it shows.
	const queued = useLiveSelection("queued", (inputs) => shownInput(inputs, item));
	const shared = useLiveSelection("queued", (inputs) => sharesNext(inputs, item));
	if (queued === undefined) return null;
	const { author, content, mentions } = saidOf(queued.entry, queued.content);
	const drawn = drawnInput(queued.entry);
	const Render = drawn === undefined ? undefined : renderers?.get(queued.entry!.kind)?.value.component;
	const message = {
		// An entry of another plugin's kind (no harness author): "Someone", as once committed; no entry at all is a
		// plain input, placed as Durable's own `pi.user`.
		sender: queued.entry !== undefined && author === undefined ? SOMEONE : senderOf(author, senders),
		text: textOf(content),
		mentions,
		images: <Images images={imagesOf(content)} />,
		pending: true,
		note: shared ? undefined : labels.queued(queued.mode),
		// A drawn input (a page's send) shows its renderer's body, without the words its model message holds.
		...(drawn === undefined || Render === undefined
			? {}
			: {
					text: "",
					images: undefined,
					body: <DrawnBody committed={undefined} data={drawn.data} kind={queued.entry!.kind} Render={Render} />,
				}),
	};
	if (message.sender.kind !== "reader" || withdraw === undefined || me?.kind !== "person")
		return <UserMessage {...message} />;
	// A drawn input holds no words of the reader's to edit: Cancel alone.
	const takeBack = drawn === undefined ? "edit-cancel" : "cancel";
	return (
		<OwnQueued
			item={item}
			message={message}
			person={me.person}
			steer={queued.mode === "steer"}
			takeBack={takeBack}
			withdraw={withdraw}
			sendNow={sendNow}
		/>
	);
}

/** A queued input as the transcript shows it: a steer or a follow-up (a write is drawn once committed). */
type ShownInput = QueuedInput & { readonly mode: "steer" | "followUp" };

/** Queued input `item` among `inputs`, while it is shown: the inbox's own object, kept while unchanged. */
function shownInput(inputs: readonly QueuedInput[], item: number): ShownInput | undefined {
	const input = inputs.find((each) => each.id === item);
	return input !== undefined && showsQueuedInput(input) ? input : undefined;
}

/** Whether shown input `item` is followed by one queued the same way by the same sender (which carries the note). */
function sharesNext(inputs: readonly QueuedInput[], item: number): boolean {
	const shown = inputs.filter(showsQueuedInput);
	const at = shown.findIndex((input) => input.id === item);
	const queued = shown[at];
	const next = shown[at + 1];
	if (queued === undefined || next === undefined || next.mode !== queued.mode) return false;
	return sameAuthor(saidOf(queued.entry, queued.content).author, inputAuthor(next.entry));
}

/**
 * The reader's own queued message `item` with Edit and Cancel, each taking it back through the feed's `withdraw`
 * (only its sender may): Edit puts its words and mentions back into the composer's draft, before what is written
 * there, and the focus in the field; Cancel does the same, as Pi's TUI puts queued messages back into the editor
 * rather than dropping them, so a Cancel loses nothing written (a drawn input, with no words to put back, is
 * dropped). Taken back, it leaves the queue (the view). One the run took
 * meanwhile, or a Stop withdrew, is `gone`: nothing changes, and the composer says so above the field, as it says why
 * a withdrawal failed.
 */
function OwnQueued(props: {
	readonly message: Omit<ComponentProps<typeof UserMessage>, "actions">;
	readonly item: number;
	readonly person: PersonId;
	readonly withdraw: NonNullable<TranscriptShared["withdraw"]>;
	/** Whether it is a steer (queued to join the run) rather than a follow-up. */
	readonly steer: boolean;
	/** What the reader may do: take it back to edit it or cancel it, or (a drawn input) only cancel it. */
	readonly takeBack: "edit-cancel" | "cancel";
	readonly sendNow: TranscriptShared["sendNow"];
}) {
	const { t } = useMessages(messages);
	const action = useAction();
	const { session, conversation } = useTranscript();
	const draft = useDraftStore(props.person, conversationDraft(session, conversation));
	const { message, item, withdraw, sendNow, steer } = props;
	const takeBack = async () => {
		const result = await action.run((ctx) => withdraw(item, ctx));
		// Busy: the take-back pressed before is still out (its buttons show it), and its outcome is what counts.
		if (result.kind === "busy") return;
		if (result.kind === "failed") draft.failed(result.error);
		else if (result.value === "gone") draft.failed(t("queuedGone"));
		else if (props.takeBack === "edit-cancel")
			draft.takenBack(saidValue(message.text, message.mentions ?? NO_MENTIONS));
	};
	const taking = action.pending;
	const edit: readonly MessageAction[] = [
		{
			key: "edit",
			label: t("editQueued"),
			icon: <EditIcon />,
			disabled: taking,
			onPress: () => void takeBack(),
		},
	];
	const sendFirst = async () => {
		if (sendNow === undefined) return;
		const result = await action.run((ctx) => sendNow(item, ctx));
		// Busy: the take-back pressed before is still out (its buttons show it), and its outcome is what counts.
		if (result.kind === "busy") return;
		if (result.kind === "failed") draft.failed(result.error);
	};
	const actions: readonly MessageAction[] = [
		...(steer && sendNow !== undefined
			? [
					{
						key: "send-now",
						label: t("sendNowQueued"),
						icon: <ArrowUpwardIcon />,
						disabled: taking,
						onPress: () => void sendFirst(),
					},
				]
			: []),
		...(props.takeBack === "edit-cancel" ? edit : []),
		{
			key: "cancel",
			label: t("cancelQueued"),
			icon: <CloseIcon />,
			disabled: taking,
			onPress: () => void takeBack(),
		},
	];
	return <UserMessage {...message} actions={actions} />;
}

const NO_MENTIONS: readonly SentMention[] = [];

/**
 * The newest run that ended without an answer, with its reason; one that ended for want of a model offers Pick a model
 * where the transcript can open the composer's picker (`pickModel`). Nothing switches the model by itself.
 */
export function RunFailedRow() {
	const { t } = useMessages(messages);
	const failure = useLiveSlice("failure");
	const { pickModel } = useTranscript();
	if (failure === undefined) return null;
	const pick =
		failure.reason === "no_model" && pickModel !== undefined
			? { label: t("pickModel"), onPress: pickModel }
			: undefined;
	return <FailureNotice action={pick} detail={failure.detail ?? failure.reason} text={t("runFailed")} />;
}

/** An answer that failed: its error. */
export function FailedRow({ entry }: { readonly entry: EntryRecord }) {
	const { t } = useMessages(messages);
	const message = entry.model![0] as AssistantMessage;
	return <FailureNotice action={undefined} detail={message.errorMessage} text={t("answerFailed")} />;
}

/**
 * A row's failure: negative, its detail shown below it, and the way out when there is one (`action`). Never live: rows
 * mount and unmount as the reader scrolls, and each would be announced again.
 */
function FailureNotice({
	text,
	detail,
	action,
}: {
	readonly text: string;
	readonly detail: string | undefined;
	readonly action: { readonly label: string; readonly onPress: () => void } | undefined;
}) {
	return (
		<Notice.Root className={styles.failure} data-notice="negative" defaultOpen live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title>{text}</Notice.Title>
			{action === undefined ? null : (
				<Notice.Actions>
					<Notice.Action data-notice-action="" onClick={action.onPress}>
						{action.label}
					</Notice.Action>
				</Notice.Actions>
			)}
			{detail === undefined ? null : <Notice.Detail>{detail}</Notice.Detail>}
		</Notice.Root>
	);
}
