// The composer (`Composer` of contract.web.ts) on Elanor's Composer (Max's Composer spec), ported from p3's transcript
// plugin: words and chips (mentions of every mention type, long pastes, quoted answers) in one field; the placing view
// quotes into it through its handle (`ComposerHandle`). Enter sends and Shift+Enter adds a line; on a touch screen
// Enter adds a line and only the send button sends. Send and Enter steer an agent that is working, Alt+Enter queues the
// message until its run ended; in a session Send's menu offers both (`send-menu.tsx`). While the agent works and the
// field is empty, Stop replaces Send, and Escape stops (only then: something written, even a space, keeps the run
// going). The draft is per person and draft key (draft.ts); a reload of the plugin or the page keeps it. A send empties
// the field at once, so one can go on writing; a refused one comes back, chips and all, before what was written since,
// with the reason above the field; a queued message taken back to edit
// (the transcript's Edit) comes back the same way, with no reason, and the focus goes to the field. Above the field,
// Elanor's notices: a state the placing view gives (`state`: no model to answer, a warning without a ×), an event it
// gives (`notice`: a refused pick, with a ×), the draft not saved, the draft's last failure, and its files'
// (`upload-notices.tsx`). The composer's parts (`ComposerParts`): the completions at their triggers
// (`suggestions.tsx`), buttons beside Send and in the row below (`composer-buttons.tsx`), and how files attach
// (`attachers.tsx`): given an `Attach`, a file pasted, dropped on the field or the view (`ComposerHandle.attach`) or
// picked with Attach (the first of the controls) goes in as an upload chip at the caret and uploads at once
// (`uploads.ts`); a send holding uploads under way leaves the field at once and goes once they landed, one holding a
// failed upload sends nothing. A mention still typed as text at the open `@` sends as its chip where the list names it
// (`TriggerNamed`, `suggestions.tsx`). Mentions dropped on the view go in as chips at the caret
// (`ComposerHandle.insert`). Given `check`, it marks the mentions the agent can't read (`mention-marks.ts`).
// The completions look where the composer is and in the places its chips add (`chip-scopes.ts`).

import {
	Composer,
	type ComposerActions,
	type ComposerAttachDetails,
	type ComposerSubmitDetails,
	Notice,
} from "@earendil-works/elanor-react";
import { checkValue, type PersonId } from "@earendil-works/p4/v1";
import type { MentionWhere } from "@earendil-works/p4/v1/mentions";
import type { SendPart, WhenBusy } from "@earendil-works/p4/v1/sessions";
import { useAction, useMe, useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { MentionTypes } from "@earendil-works/p4/v1/web/mentions";
import {
	memo,
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { Attachers } from "./attachers.tsx";
import { useChipScopes } from "./chip-scopes.ts";
import {
	ChipPlaceContext,
	chipDeletion,
	chipSelectable,
	type Message,
	type MessageChip,
	pastedValue,
	quotedValue,
	renderChip,
	spokenLabel,
	toParts,
	toText,
	type UploadChip,
} from "./chips.tsx";
import styles from "./composer.module.css";
import { ComposerButtons } from "./composer-buttons.tsx";
import { type Attach, type ComposerPart, ComposerParts, type ComposerProps } from "./contract.web.ts";
import { type DraftStore, useDraftStore } from "./draft.ts";
import { ChipsProvider } from "./mention-chip.tsx";
import { type MentionMarks, mentionMarks } from "./mention-marks.ts";
import { messages } from "./messages.ts";
import { withChipAt } from "./named-mention.ts";
import { SendMenu } from "./send-menu.tsx";
import { MessageSuggestions, type TriggerNamed } from "./suggestions.tsx";
import { useTouch } from "./touch.ts";
import { UploadNotices } from "./upload-notices.tsx";
import { type DraftUploads, useDraftUploads } from "./uploads.ts";

/** The slots a composer takes in a session, and without one (`ComposerProps.slots`). */
const ALL_SLOTS: readonly ComposerPart["slot"][] = ["controls", "footer", "suggestions", "attach"];
const NO_SESSION_SLOTS: readonly ComposerPart["slot"][] = ["footer", "suggestions"];

/** The composer, rendered once the person is known: the draft is theirs. */
export function MessageComposer(props: ComposerProps) {
	const me = useMe();
	return me?.kind === "person" ? <PersonComposer {...props} person={me.person} /> : null;
}

/**
 * `person`'s composer. The placing view renders it again on each change of its own (each piece of a streaming answer)
 * with new `send` and `stop` functions. Those are read when used, and the field, prompt and suggestions are memoized,
 * so such a render reaches only the view's footer.
 */
function PersonComposer(props: ComposerProps & { readonly person: PersonId }) {
	const { t } = useMessages(messages);
	// The calls the composer makes (a send, a stop): each one counts, a send while the one before is out included (they
	// overlap, never busy); their refusals in the reader's words go to the draft.
	const { overlap } = useAction();
	const touch = useTouch();
	const store = useDraftStore(props.person, props.draft);
	const uploads = useDraftUploads(props.person, props.draft, store);
	// While the composer shows: an upload whose chip left the draft is cancelled, a landed one becomes its mention.
	useEffect(() => uploads.follow(), [uploads]);
	const actions = useRef<ComposerActions<MessageChip>>(null);
	// The latest props for the handlers below, so the handlers keep their identity and the memoized parts do not render.
	const latest = useRef({ props, overlap });
	useLayoutEffect(() => {
		latest.current = { props, overlap };
	});
	const stoppable = props.stop !== undefined;
	const stop = useCallback(() => {
		const { props, overlap } = latest.current;
		const { stop } = props;
		if (stop === undefined) return;
		void overlap(stop).then((result) => {
			if (result.kind === "failed") store.failed(result.error);
		});
	}, [store]);
	// The mention the text at the open trigger names: a send makes it a chip.
	const named = useRef<TriggerNamed | undefined>(undefined);
	// How a send goes while Send's menu submits it (`sendAs`); else the keys say.
	const picked = useRef<WhenBusy | undefined>(undefined);
	const onSubmit = useCallback(
		(value: Message, details: ComposerSubmitDetails) => {
			const at = named.current;
			named.current = undefined;
			const whenBusy = picked.current ?? whenBusyOf(details.event);
			const message = (at === undefined ? undefined : withChipAt(value, at.at, at.chip)) ?? value;
			// Enter submits even when the send button is disabled: drop an empty message here.
			const parts = toParts(message);
			if (parts.every((part) => typeof part === "string" && part.trim() === "")) return;
			// A failed upload sends nothing: its notice stays (spec, "Send with a failed file"); nor one the code before a
			// reload started: its notice says to wait or remove it.
			const sending = uploads.sending(message);
			if (sending.kind === "failed" || sending.kind === "stranded") return;
			if (details.event?.type === "click") {
				// A tap on Send closes a phone's keyboard (spec row). Pressed with a keyboard, Send turns disabled as the
				// field empties, so the focus goes back to the text.
				if (touch) actions.current?.blur();
				else actions.current?.focus({ at: "end" });
			}
			actions.current?.clearHistory();
			const sendNumber = store.sent();
			uploads.dismissLeftOut();
			const send = (sent: Message, sentParts: readonly SendPart[]) => {
				const { props, overlap } = latest.current;
				void overlap((ctx) => props.send(sentParts, whenBusy, ctx)).then((result) => {
					if (result.kind === "failed") store.refused(sent, result.error, sendNumber);
				});
			};
			latest.current.props.notice?.onClose();
			if (sending.kind === "ready") send(message, parts);
			// Sent once its files landed; one failing puts it back where it was sent, its failed chip saying so with its
			// notice (no focus taken: the person may be writing elsewhere).
			else
				void sending.landed.then((landed) =>
					landed === undefined ? store.returned(message, sendNumber) : send(landed, toParts(landed)),
				);
		},
		[store, uploads, touch],
	);
	// Elanor's `submit` calls `onSubmit` at once, or not at all.
	const sendAs = useCallback((whenBusy: WhenBusy) => {
		picked.current = whenBusy;
		try {
			actions.current?.submit();
		} finally {
			picked.current = undefined;
		}
	}, []);
	// Not on a touch screen: the focus would raise the keyboard unasked.
	const focusText = useCallback(() => {
		if (!touch) actions.current?.focus({ at: "caret" });
	}, [touch]);
	const slots = props.slots ?? (props.where.session === undefined ? NO_SESSION_SLOTS : ALL_SLOTS);
	const attaching = slots.includes("attach");
	// How files attach here: the first `attach` part's report while the slot is taken (none: the composer takes no
	// files; the slot dropped, its parts' last report goes with them).
	const [reported, setAttach] = useState<Attach>();
	const attach = attaching ? reported : undefined;
	const attachable = attach !== undefined;
	const onAttach = useCallback(
		(files: File[], details: ComposerAttachDetails<MessageChip>) => {
			if (attach === undefined) return;
			const chips = uploads.attach(files, attach);
			if (chips.length > 0) details.insert(spaced(chips));
		},
		[attach, uploads],
	);
	useImperativeHandle(
		props.ref,
		() => ({
			attach: attachable ? (files) => actions.current?.attach([...files]) : undefined,
			quote: (quote) => {
				const composer = actions.current;
				if (composer === null) return;
				const value = quotedValue(quote, composer.getValue());
				if (value.length > 0) composer.insert(value, { startLine: true });
				// Not `focusText`: focus on a touch screen too, as the person asked to reply (spec, "Focus and keyboard").
				composer.focus({ at: "caret" });
			},
			insert: (value) => {
				const content = typeof value === "string" ? value : [...value];
				if (actions.current?.insert(content, { space: true })) focusText();
			},
		}),
		[attachable, focusText],
	);
	// A queued message taken back to edit: the focus to the field, on a touch screen too, as the person asked to edit.
	useEffect(() => store.onTakenBack(() => actions.current?.focus({ at: "end" })), [store]);
	const onClose = useCallback(() => {
		store.dismiss();
		focusText();
	}, [store, focusText]);
	// The placing view's notice and state by their fields: a new object of the same words renders nothing; the
	// notice's `onClose` read when its × is pressed.
	const { footer, where, placeholder } = props;
	const noticeText = props.notice?.text;
	const stateText = props.state?.text;
	const stateLive = props.state?.live;
	const closeNotice = useCallback(() => {
		latest.current.props.notice?.onClose();
		focusText();
	}, [focusText]);
	const controls = slots.includes("controls");
	const footers = slots.includes("footer");
	const suggesting = slots.includes("suggestions");
	// Steering or queueing means something only to a session's agent.
	const menu = where.session === undefined ? undefined : sendAs;
	const parts = useRegistry(ComposerParts);
	// The row below the field shows only with something in it.
	const footed = useMemo(
		() =>
			footer !== undefined || (footers && [...(parts?.values() ?? [])].some(({ value }) => value.slot === "footer")),
		[footer, footers, parts],
	);
	const field = useMemo(
		() => (
			<Composer.InputGroup data-composer-field="">
				<Composer.Prompt aria-label={t("message")} data-message="" placeholder={placeholder ?? t("placeholder")} />
				<Composer.Controls className={styles.controls}>
					{attachable ? (
						<Composer.Attach
							aria-label={t("attach")}
							className={styles.attach}
							data-composer-attach=""
							multiple
						/>
					) : null}
					{controls ? <ComposerButtons slot="controls" where={where} /> : null}
					<SendOrStop sendAs={menu} stop={stoppable ? stop : undefined} />
				</Composer.Controls>
			</Composer.InputGroup>
		),
		[t, stoppable, stop, where, controls, placeholder, attachable, menu],
	);
	// The completions look in the composer's place and in the places the draft's chips add.
	const scopes = useChipScopes(store, where, props.location);
	const suggestions = useMemo(
		() => (suggesting ? <MessageSuggestions named={named} scopes={scopes} where={where} /> : null),
		[where, scopes, suggesting],
	);
	const marks = useMemo(
		() =>
			mentionMarks(
				() => latest.current.props.check,
				() => latest.current.overlap,
			),
		[],
	);
	useEffect(() => marks.close, [marks]);
	// A check that arrives or changes (the hold went live, a reload) asks again, a restored draft's chips included; one
	// that goes (Send withdrawn) clears the marks and drops an ask under way.
	const { check } = props;
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs at each change of `check`, which `marks` reads through `latest`.
	useEffect(() => marks.recheck(), [check, marks]);
	const content = useMemo(
		() => (
			<>
				<StoppingPanel stop={stoppable ? stop : undefined} onFocus={marks.recheck}>
					<Composer.Header>
						{stateText === undefined ? null : (
							<Notice.Root data-composer-state="" key={stateText} live={stateLive} semantic="warning">
								<Notice.Icon />
								<Notice.Title>{stateText}</Notice.Title>
							</Notice.Root>
						)}
						{noticeText === undefined ? null : <EventNotice onClose={closeNotice} text={noticeText} />}
						<DraftNotices onClose={onClose} store={store} />
						<UploadNotices focus={focusText} uploads={uploads} />
					</Composer.Header>
					{field}
					{footed ? (
						<Composer.Footer data-composer-footer="">
							{footers ? <ComposerButtons slot="footer" where={where} /> : null}
							{footer}
						</Composer.Footer>
					) : null}
				</StoppingPanel>
				{suggestions}
				{attaching ? <Attachers onAttach={setAttach} where={where} /> : null}
			</>
		),
		[
			field,
			footer,
			footed,
			footers,
			noticeText,
			closeNotice,
			stateText,
			stateLive,
			suggestions,
			store,
			stoppable,
			stop,
			onClose,
			focusText,
			where,
			marks,
			uploads,
			attaching,
		],
	);
	return (
		<DraftRoot
			actions={actions}
			draft={props.draft}
			marks={marks}
			onAttach={attachable ? onAttach : undefined}
			onSubmit={onSubmit}
			store={store}
			touch={touch}
			uploads={uploads}
			where={where}
		>
			{content}
		</DraftRoot>
	);
}

/** The composer's root over draft `store`, memoized: typing renders only it and the prompt, never `children`. */
const DraftRoot = memo(function DraftRoot(props: {
	readonly store: DraftStore;
	/** The draft's key; each draft has its own undo history. */
	readonly draft: string;
	readonly touch: boolean;
	readonly actions: RefObject<ComposerActions<MessageChip> | null>;
	readonly onSubmit: (message: Message, details: ComposerSubmitDetails) => void;
	/** Takes files pasted, dropped or picked; none: the composer takes no files. */
	readonly onAttach: ((files: File[], details: ComposerAttachDetails<MessageChip>) => void) | undefined;
	readonly where: MentionWhere;
	readonly marks: MentionMarks;
	readonly uploads: DraftUploads;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const types = useRegistry(MentionTypes);
	const { store, actions, marks, where, uploads } = props;
	const value = useSyncExternalStore(store.subscribe, () => store.read().value);
	const marked = useSyncExternalStore(marks.subscribe, marks.read);
	useEffect(() => marks.track(value), [marks, value]);
	const place = useMemo(() => ({ where, marks: marked, uploads }), [where, marked, uploads]);
	const describe = (chip: MessageChip): string => {
		switch (chip.kind) {
			case "mention": {
				const entry = types?.get(chip.type)?.value;
				// A trust boundary: a draft's subject is stored data, from before its type changed or written by hand. A
				// chip of a type this page doesn't have, or a subject its schema refuses, shows as words: say its label.
				if (entry === undefined || checkValue(entry.type.subject, chip.subject) !== undefined) return chip.label;
				// Checked against the type's schema just above: the subject the type's `describe` takes.
				return text(entry.page.describe?.(chip.subject) ?? entry.page.title);
			}
			case "paste":
				return t("pastedText");
			case "quote":
				return t("quotedResponse");
			case "upload":
				return t("uploadedFile");
		}
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: focused once, when the composer comes.
	useEffect(() => {
		// Not on a touch screen: the focus would raise the keyboard unasked.
		if (!props.touch) actions.current?.focus({ at: "end" });
	}, []);
	// Around the root: Elanor renders the chips beside its children, inside its own contexts only.
	return (
		<ChipPlaceContext value={place}>
			<ChipsProvider>
				<Composer.Root<MessageChip>
					actionsRef={actions}
					chipDeletion={chipDeletion}
					chipSelectable={chipSelectable}
					getChipDescription={describe}
					getChipRemovedMessage={(chip) => t("chipRemoved", spokenLabel(chip))}
					getChipSelectedMessage={(chip, key) => t("chipSelected", spokenLabel(chip), describe(chip), key)}
					getPastedValue={(text) => pastedValue(text, (lines) => t("lines", lines))}
					historyKey={props.draft}
					onAttach={props.onAttach}
					onSubmit={props.onSubmit}
					onValueChange={store.edit}
					renderChip={renderChip}
					// On a touch screen Enter adds a line; only the send button sends.
					submitShortcut={props.touch ? "mod-enter" : "enter"}
					toText={toText}
					value={value}
				>
					{props.children}
				</Composer.Root>
			</ChipsProvider>
		</ChipPlaceContext>
	);
});

/**
 * The composer's panel, where Escape stops the run under Stop's own rule: only when `stop` is given (the agent works,
 * the holder has Stop) and the field is empty (Elanor's `empty`, the same the button reads: a space is something
 * written). An open popup (the suggestions) takes Escape first: it is handled on bubbling. An input method's Escape is
 * its own (it cancels the composition, Astra, round 2): a composing key event is left to it, as Elanor's editor does.
 */
function StoppingPanel({
	stop,
	onFocus,
	children,
}: {
	readonly stop: (() => void) | undefined;
	readonly onFocus: () => void;
	readonly children: ReactNode;
}) {
	const { empty } = Composer.useStatus();
	return (
		<Composer.Panel
			className={styles.panel}
			data-composer=""
			onFocus={(event) => {
				// Focus moving inside the panel (a button, the field) is no new visit: only one from outside asks again.
				if (!event.currentTarget.contains(event.relatedTarget)) onFocus();
			}}
			onKeyDown={(event) => {
				if (event.key !== "Escape" || event.nativeEvent.isComposing || event.defaultPrevented) return;
				if (stop === undefined || !empty) return;
				event.preventDefault();
				stop();
			}}
		>
			{children}
		</Composer.Panel>
	);
}

/**
 * Stop while the agent works and nothing is written (a press meant for Stop never sends), else Send: with its menu
 * given `sendAs`.
 */
function SendOrStop({
	stop,
	sendAs,
}: {
	readonly stop: (() => void) | undefined;
	readonly sendAs: ((whenBusy: WhenBusy) => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const { empty } = Composer.useStatus();
	if (stop !== undefined && empty)
		return <Composer.Stop aria-label={t("stop")} data-composer-stop="" key="stop" onClick={stop} />;
	return sendAs === undefined ? (
		<Composer.Submit aria-label={t("send")} data-composer-send="" disabled={empty} key="send" />
	) : (
		<SendMenu disabled={empty} key="send" sendAs={sendAs} />
	);
}

/** How a send by `event` goes: Alt+Enter queues it as a follow-up; Enter, a press of Send and a form's submit steer. */
function whenBusyOf(event: Event | undefined): WhenBusy {
	return event instanceof KeyboardEvent && event.altKey ? "followUp" : "steer";
}

/** The notices above the field for draft `store`: the draft not saved (a state, no ×), the last failure. */
function DraftNotices({ store, onClose }: { readonly store: DraftStore; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const unsaved = useSyncExternalStore(store.subscribe, () => store.read().unsaved);
	const failure = useSyncExternalStore(store.subscribe, () => store.read().failure);
	return (
		<>
			{unsaved ? (
				<Notice.Root data-notice="warning" semantic="warning">
					<Notice.Icon />
					<Notice.Title>{t("draftNotSaved")}</Notice.Title>
				</Notice.Root>
			) : null}
			{failure === undefined ? null : <EventNotice onClose={onClose} text={failure} />}
		</>
	);
}

/** An event above the field (a refused send or pick): negative, with a ×, which calls `onClose` once it has closed. */
function EventNotice({ text, onClose }: { readonly text: string; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Notice.Root data-notice="negative" onClose={onClose} semantic="negative">
			<Notice.Icon />
			<Notice.Title>{text}</Notice.Title>
			<Notice.Close aria-label={t("close")} />
		</Notice.Root>
	);
}

/** Upload chips as they go in together: in their order, a space between them. */
function spaced(chips: readonly UploadChip[]): (string | MessageChip)[] {
	return chips.flatMap((chip, at) => (at === 0 ? [chip] : [" ", chip]));
}
