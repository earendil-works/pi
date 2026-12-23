// The composer (`Composer` of contract.web.ts) on Elanor's Composer (Max's Composer spec): words and chips in a field.
// While the agent works, Escape stops only with the field empty: something written, even a space, keeps the run going.
// A send empties the field at once, so one can go on writing; a refused one comes back, chips and all, before what was
// written since. A send holding uploads under way leaves the field at once and goes once they landed; one holding a
// failed upload sends nothing. The draft is per person and draft key; a reload of the plugin or the page keeps it.
// A press on a control above the field (a notice's, the placing view's header's) keeps the focus in the text (a phone's
// keyboard stays up). Outside a session (a new-session screen), files are held as pending chips until a send; its host
// hands the send over to the session it made (`HandOver`), and the page sends it there from then on
// (`handed-sends.tsx`), its held files uploaded into that session; a send waiting on its files says so above the field.

import {
	Composer,
	type ComposerActions,
	type ComposerAttachDetails,
	type ComposerSubmitDetails,
	Notice,
} from "@earendil-works/elanor-react";
import { checkValue, type PersonId } from "@earendil-works/pi-roam/v1";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import type { SendPart, SendTo, WhenBusy } from "@earendil-works/pi-roam/v1/sessions";
import {
	useAction,
	useHost,
	useKeyMatch,
	useMe,
	useMessages,
	useMessageText,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { MentionTypes, pastedMentionParts } from "@earendil-works/pi-roam/v1/web/mentions";
import {
	type CompositionEvent,
	type KeyboardEvent,
	memo,
	type ReactNode,
	type RefObject,
	useCallback,
	useContext,
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { Attachers, PARTS_LOADING, type PartsReport, useAttachParts } from "./attachers.tsx";
import { ChatPending } from "./chat-mode.tsx";
import { ChatToggle } from "./chat-toggle.tsx";
import { useChipScopes } from "./chip-scopes.ts";
import {
	ChipPlaceContext,
	chipDeletion,
	chipSelectable,
	isUpload,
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
import { ComposerButtons, keepFocusOnControls } from "./composer-buttons.tsx";
import { ChatMode, Queue, Send, SendOther, Stop } from "./composer-keys.ts";
import {
	type ComposerChat,
	type ComposerPart,
	ComposerParts,
	type ComposerProps,
	type HandOver,
} from "./contract.web.ts";
import { type DraftStore, useDraftStore } from "./draft.ts";
import { handOver } from "./handed-sends.tsx";
import { useKeyboardUp } from "./keyboard.ts";
import { ChipsProvider } from "./mention-chip.tsx";
import { type MentionMarks, mentionMarks } from "./mention-marks.ts";
import { messages } from "./messages.ts";
import { withChipAt } from "./named-mention.ts";
import { SendMenu } from "./send-menu.tsx";
import { MessageSuggestions, type TriggerNamed } from "./suggestions.tsx";
import { useTouch } from "./touch.ts";
import { UploadNotices } from "./upload-notices.tsx";
import { type AttachPartNow, type Deferred, type DraftUploads, useDraftUploads } from "./uploads.ts";

/** The slots a composer takes unless its placing view picks (`ComposerProps.slots`): all of them. */
const ALL_SLOTS: readonly ComposerPart["slot"][] = ["controls", "footer", "below", "suggestions", "attach"];

/** Where no `attach` part is (the slot dropped): no part attaches. */
const NOWHERE: AttachPartNow = () => undefined;

/**
 * The composer's input method: whether it composes now, and the `timeStamp` of its last `compositionend`. WebKit can
 * deliver the key that ends a composition after `compositionend`, with `isComposing` false and possibly without
 * keyCode 229: a key whose own `timeStamp` is within `INPUT_METHOD_END_MS` of the end, in either order (Safari can
 * timestamp the keydown before the compositionend), is that key too. `timeStamp` is when the browser dispatched the
 * event, not when this handler ran.
 */
const INPUT_METHOD_END_MS = 50;

/** The composer's input method state (`inputMethodKey` reads it). */
type InputMethodState = { composing: boolean; endedAt: number | undefined };

/**
 * Whether `event` is the input method's own: a composing key, keyCode 229, or a key pressed right after `input`'s
 * composition ended (`INPUT_METHOD_END_MS`). The key is then left to the input method and the browser's editor.
 */
function inputMethodKey(event: KeyboardEvent<HTMLDivElement>["nativeEvent"], input: InputMethodState): boolean {
	if (event.isComposing || event.keyCode === 229 || input.composing) return true;
	return (
		input.endedAt !== undefined &&
		input.endedAt > 0 &&
		event.timeStamp > 0 &&
		Math.abs(event.timeStamp - input.endedAt) < INPUT_METHOD_END_MS
	);
}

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
	// The footer hides only while the keyboard is up, not whenever the field has the focus (`keyboard.ts`).
	const keyboardUp = useKeyboardUp(touch);
	const store = useDraftStore(props.person, props.draft);
	const uploads = useDraftUploads(props.person, props.draft, store);
	// While the composer shows: an upload whose chip left the draft is cancelled, a landed one becomes its mention.
	useEffect(() => uploads.follow(), [uploads]);
	const actions = useRef<ComposerActions<MessageChip>>(null);
	// The latest props for the handlers below, so the handlers keep their identity and the memoized parts do not render.
	const chatPending = useContext(ChatPending);
	const latest = useRef({ props, overlap, chatPending });
	useLayoutEffect(() => {
		latest.current = { props, overlap, chatPending };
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
	// Where a send outside a session goes on once its host handed it over: the page, so it goes on when the composer goes.
	const host = useHost();
	// The mention the text at the open trigger names: a send makes it a chip.
	const named = useRef<TriggerNamed | undefined>(undefined);
	// How a send goes while Send's menu or a key submits it (`sendAs`); else a press of Send steers, to whom chat mode
	// says.
	const picked = useRef<{ readonly whenBusy: WhenBusy; readonly to: SendTo | undefined } | undefined>(undefined);
	// The field's input method: the keys that compose or end a composition are its own, never the composer's.
	const inputMethod = useRef<InputMethodState>({ composing: false, endedAt: undefined });
	const onCompositionStart = useCallback(() => {
		inputMethod.current.composing = true;
		inputMethod.current.endedAt = undefined;
	}, []);
	const onCompositionEnd = useCallback((event: CompositionEvent<HTMLDivElement>) => {
		inputMethod.current.composing = false;
		inputMethod.current.endedAt = event.nativeEvent.timeStamp;
	}, []);
	// A composition dropped without its `compositionend` (the field lost the focus) must not keep every key its own.
	const onBlur = useCallback(() => {
		inputMethod.current.composing = false;
		inputMethod.current.endedAt = undefined;
	}, []);
	const onSubmit = useCallback(
		(value: Message, details: ComposerSubmitDetails) => {
			// A shortcut or form can submit even with Send disabled. Don't clear or queue this draft.
			if (latest.current.chatPending) return;
			const at = named.current;
			named.current = undefined;
			// Elanor sends on no key of its own (`onPromptKey`): a press of Send and a form's submit steer, to whom chat mode
			// says.
			const whenBusy = picked.current?.whenBusy ?? "steer";
			const how = { whenBusy, to: picked.current?.to ?? modeTo(latest.current.props.chat) };
			const message = (at === undefined ? undefined : withChipAt(value, at.at, at.chip)) ?? value;
			// Enter submits even when the send button is disabled: drop an empty message here. A file is something sent,
			// whatever its name (its chip reads as its name until it lands).
			const parts = toParts(message);
			if (!message.some(isUpload) && parts.every((part) => typeof part === "string" && part.trim() === "")) return;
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
				void overlap((ctx) => props.send(sentParts, how, ctx)).then((result) => {
					if (result.kind === "failed") store.refused(sent, result.error, sendNumber);
				});
			};
			// Outside a session: once its host handed it over to the session it made, the page sends it there; until then a
			// refusal puts it back here, its held files held again.
			const sendOutside = (files: Deferred | undefined) => {
				const { props, overlap } = latest.current;
				let handed = false;
				const over: HandOver = (session) => {
					if (handed) return;
					handed = true;
					handOver(
						{ person: props.person, session, message, how, files, source: store, sent: sendNumber },
						host,
						t("handedNotSent"),
					);
				};
				void overlap((ctx) => props.send(parts, how, ctx, over)).then((result) => {
					if (handed) return;
					// Answered without a handover: its host sent it itself, and its held files are let go.
					if (result.kind !== "failed") {
						files?.handOver();
						return;
					}
					files?.back();
					store.refused(message, result.error, sendNumber);
				});
			};
			latest.current.props.notice?.onClose();
			switch (sending.kind) {
				case "ready":
					if (latest.current.props.where.session === undefined) sendOutside(undefined);
					else send(message, parts);
					return;
				case "waiting":
					// Sent once its files landed; one failing puts it back where it was sent, its failed chip saying so
					// with its notice (no focus taken: the person may be writing elsewhere).
					void sending.landed.then((landed) =>
						landed === undefined ? store.returned(message, sendNumber) : send(landed, toParts(landed)),
					);
					return;
				case "deferred":
					// Its held files go over with it into the session its host made.
					sendOutside(sending.files);
			}
		},
		[store, uploads, touch, t, host],
	);
	// Elanor's `submit` calls `onSubmit` at once, or not at all. `to` left out: to whom chat mode says.
	const sendAs = useCallback((whenBusy: WhenBusy, to?: SendTo) => {
		picked.current = { whenBusy, to };
		try {
			actions.current?.submit();
		} finally {
			picked.current = undefined;
		}
	}, []);
	const isSend = useKeyMatch(Send);
	const isQueue = useKeyMatch(Queue);
	const isSendOther = useKeyMatch(SendOther);
	const isChatMode = useKeyMatch(ChatMode);
	// The field's own keys, the person's to change: Queue queues, Send steers (not on a touch screen, where Enter adds a
	// line and only the send button sends); with chat mode, Send other sends the other way (to Pi while it is on, to
	// the people while it is off) and Chat mode switches it. Elanor's own key (`submitShortcut`, mod+Enter) is held
	// back when it is none of them, so only the person's keys send; any other key goes on to Elanor's editor (a line, a
	// chip's Backspace).
	const onPromptKey = useCallback(
		(event: KeyboardEvent<HTMLDivElement>) => {
			const native = event.nativeEvent;
			// An input method's keys are its own (`inputMethodKey`), and an open list at the caret takes Enter first.
			if (inputMethodKey(native, inputMethod.current) || event.defaultPrevented) return;
			if (event.currentTarget.hasAttribute("data-popup-open")) return;
			const chat = latest.current.props.chat;
			const queue = isQueue(native);
			// Send and Queue first: a person who moved Send onto Send other's key sends with it.
			if (queue || (!touch && isSend(native))) {
				event.preventDefault();
				sendAs(queue ? "followUp" : "steer");
			} else if (chat !== undefined && isChatMode(native)) {
				event.preventDefault();
				chat.toggle();
			} else if (chat !== undefined && isSendOther(native)) {
				event.preventDefault();
				sendAs("steer", otherTo(chat.on));
			} else if (native.key === "Enter" && !native.shiftKey && (native.metaKey || native.ctrlKey))
				event.preventDefault();
		},
		[isSend, isQueue, isSendOther, isChatMode, touch, sendAs],
	);
	// Not on a touch screen: the focus would raise the keyboard unasked.
	const focusText = useCallback(() => {
		if (!touch) actions.current?.focus({ at: "caret" });
	}, [touch]);
	const slots = props.slots ?? ALL_SLOTS;
	const attaching = slots.includes("attach");
	// Outside a session, files are held until a send makes one, while any `attach` part could take them there.
	const holding = attaching && props.where.session === undefined;
	const attachParts = useAttachParts();
	// How files attach here: the `attach` parts' report while the slot is taken in a session (none attaching: the
	// composer takes no files; the slot dropped, its parts' last report is ignored).
	const [reported, onReport] = useState<PartsReport>(PARTS_LOADING);
	const report = attaching && !holding ? reported : undefined;
	const attach = report?.kind === "attach" ? report : undefined;
	const attachable = holding ? attachParts.length > 0 : attach !== undefined;
	const onAttach = useCallback(
		(files: File[], details: ComposerAttachDetails<MessageChip>) => {
			const chips = holding ? uploads.hold(files) : attach === undefined ? [] : uploads.attach(files, attach);
			if (chips.length > 0) details.insert(spaced(chips));
		},
		[attach, holding, uploads],
	);
	// The failures' Retry: every failed upload again, through the part it went through (its current code); one whose
	// part loads stays as it was; one whose part left, or another plugin's in its place, retries nothing and says so.
	// Held files never fail here: they upload in the session their send was handed over to.
	const retry = useCallback(() => uploads.retry(report?.now ?? NOWHERE), [uploads, report]);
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
			fill: (text) => {
				// The draft's whole value: an empty text is no segment (a value holds no empty strings).
				store.edit(text === "" ? [] : [text]);
				// As a message taken back: the caret at the end, but no focus on a touch screen (no keyboard unasked).
				if (!touch) actions.current?.focus({ at: "end" });
			},
		}),
		[attachable, focusText, store, touch],
	);
	// A queued message taken back to edit: the focus to the field's end, on a touch screen too, as the person asked to
	// edit. The focus given back by a control of the transcript that went (a compaction's Cancel): at the caret, not on
	// a touch screen.
	useEffect(
		() => store.onFocus((why) => (why === "taken-back" ? actions.current?.focus({ at: "end" }) : focusText())),
		[store, focusText],
	);
	const onClose = useCallback(() => {
		store.dismiss();
		focusText();
	}, [store, focusText]);
	// The placing view's notice by its fields: a new object of the same words renders nothing; its `onClose` read when
	// its × is pressed.
	const { footer, header, where, placeholder } = props;
	const noticeText = props.notice?.text;
	const closeNotice = useCallback(() => {
		latest.current.props.notice?.onClose();
		focusText();
	}, [focusText]);
	const controls = slots.includes("controls");
	const footers = slots.includes("footer");
	const belows = slots.includes("below");
	const suggesting = slots.includes("suggestions");
	// Steering or queueing means something only to a session's agent.
	const menu = where.session === undefined ? undefined : sendAs;
	const { chat } = props;
	const chatOn = chat?.on;
	const chatToggle = chat?.toggle;
	const parts = useRegistry(ComposerParts);
	// The row below the field shows only with something in it.
	const footed = useMemo(
		() =>
			footer !== undefined || (footers && [...(parts?.values() ?? [])].some(({ value }) => value.slot === "footer")),
		[footer, footers, parts],
	);
	// The row under the frame shows only with a part of its slot registered.
	const below = useMemo(
		() => belows && [...(parts?.values() ?? [])].some(({ value }) => value.slot === "below"),
		[belows, parts],
	);
	const field = useMemo(
		() => (
			<Composer.InputGroup data-composer-field="">
				<Composer.Prompt
					aria-label={t("message")}
					data-message=""
					onBlur={onBlur}
					onCompositionEnd={onCompositionEnd}
					onCompositionStart={onCompositionStart}
					onKeyDown={onPromptKey}
					placeholder={placeholder ?? t("placeholder")}
				/>
				<Composer.Controls className={styles.controls}>
					{attachable ? (
						<Composer.Attach
							aria-label={t("attach")}
							className={styles.attach}
							data-composer-attach=""
							multiple
						/>
					) : null}
					{chatOn === undefined || chatToggle === undefined ? null : (
						<ChatToggle on={chatOn} toggle={chatToggle} />
					)}
					{controls ? <ComposerButtons slot="controls" where={where} /> : null}
					<SendOrStop
						other={chatOn === undefined ? undefined : otherTo(chatOn)}
						sendAs={menu}
						stop={stoppable ? stop : undefined}
					/>
				</Composer.Controls>
			</Composer.InputGroup>
		),
		[
			t,
			stoppable,
			stop,
			where,
			controls,
			placeholder,
			attachable,
			menu,
			onBlur,
			onCompositionEnd,
			onCompositionStart,
			onPromptKey,
			chatOn,
			chatToggle,
		],
	);
	// The completions look in the composer's place and in the places the draft's chips add.
	const { location } = props;
	const scopes = useChipScopes(store, where, location);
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
				<StoppingPanel
					inputMethod={inputMethod}
					keyboardUp={keyboardUp}
					stop={stoppable ? stop : undefined}
					onFocus={marks.recheck}
				>
					{/* A press on a notice's ×, Retry or action keeps the focus in the text: a phone's keyboard stays up, and
					    nothing moves under the tap. */}
					<Composer.Header className={styles.notices} onMouseDown={keepFocusOnControls}>
						{header}
						{noticeText === undefined ? null : <EventNotice onClose={closeNotice} text={noticeText} />}
						<DraftNotices onClose={onClose} store={store} />
						<UploadNotices focus={focusText} retry={retry} uploads={uploads} />
					</Composer.Header>
					{field}
					{footed ? (
						<Composer.Footer data-composer-footer="">
							{footers ? <ComposerButtons slot="footer" where={where} /> : null}
							{footer}
						</Composer.Footer>
					) : null}
				</StoppingPanel>
				{below ? (
					<div className={styles.below} data-composer-below="">
						<ComposerButtons slot="below" where={where} />
					</div>
				) : null}
				{suggestions}
				{attaching && !holding ? <Attachers onReport={onReport} where={where} /> : null}
			</>
		),
		[
			field,
			footer,
			footed,
			footers,
			below,
			header,
			noticeText,
			closeNotice,
			suggestions,
			store,
			stoppable,
			stop,
			keyboardUp,
			onClose,
			focusText,
			where,
			marks,
			uploads,
			attaching,
			holding,
			retry,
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
		// Never raise a touch keyboard unasked or interrupt a field (or a control still loading its action)
		// the person focused while the conversation was opening.
		if (props.touch || document.activeElement?.matches('input, textarea, [aria-busy="true"]')) return;
		actions.current?.focus({ at: "end" });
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
					getPastedValue={(text, { event }) =>
						pastedValue(
							text,
							(lines) => t("lines", lines),
							event.clipboardData === null ? undefined : pastedMentionParts(event.clipboardData),
						)
					}
					historyKey={props.draft}
					onAttach={props.onAttach}
					onSubmit={props.onSubmit}
					onValueChange={store.edit}
					renderChip={renderChip}
					// Elanor's own key, which the field holds back unless it is Send or Queue (`onPromptKey`): Enter adds a line
					// unless the person's Send is Enter.
					submitShortcut="mod-enter"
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
 * its own (it cancels the composition): a composing key event is left to it, as Elanor's editor does.
 */
function StoppingPanel({
	stop,
	keyboardUp,
	inputMethod,
	onFocus,
	children,
}: {
	readonly stop: (() => void) | undefined;
	/** Whether an on-screen keyboard takes room from the page: `data-keyboard-up`, read with the field's focus by CSS. */
	readonly keyboardUp: boolean;
	/** The field's input method state (`inputMethodKey` reads it). */
	readonly inputMethod: RefObject<InputMethodState>;
	readonly onFocus: () => void;
	readonly children: ReactNode;
}) {
	const { empty } = Composer.useStatus();
	const isStop = useKeyMatch(Stop);
	return (
		<Composer.Panel
			className={styles.panel}
			data-composer=""
			data-keyboard-up={keyboardUp ? "" : undefined}
			onFocus={(event) => {
				// Focus moving inside the panel (a button, the field) is no new visit: only one from outside asks again.
				if (!event.currentTarget.contains(event.relatedTarget)) onFocus();
			}}
			onKeyDown={(event) => {
				if (!isStop(event.nativeEvent) || inputMethodKey(event.nativeEvent, inputMethod.current)) return;
				if (event.defaultPrevented || stop === undefined || !empty) return;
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
	other,
}: {
	readonly stop: (() => void) | undefined;
	readonly sendAs: ((whenBusy: WhenBusy, to?: SendTo) => void) | undefined;
	/** Whom Send's menu offers to send to the other way, with chat mode (`ComposerProps.chat`). */
	readonly other: SendTo | undefined;
}) {
	const { t } = useMessages(messages);
	const { empty } = Composer.useStatus();
	const disabled = useContext(ChatPending) || empty;
	if (stop !== undefined && empty) {
		// Stop owns the focus handoff but fixes its hierarchy to primary. Give its button Send's hierarchy instead.
		return (
			<Composer.Stop
				aria-label={t("stop")}
				data-composer-stop=""
				key="stop"
				onClick={stop}
				render={<button data-hierarchy="tertiary" type="button" />}
				semantic="information"
			/>
		);
	}
	return sendAs === undefined ? (
		<Composer.Submit aria-label={t("send")} data-composer-send="" disabled={disabled} key="send" />
	) : (
		<SendMenu disabled={disabled} key="send" other={other} sendAs={sendAs} />
	);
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

/** Whom a send goes to as chat mode says: the people while it is on, else (none given too) the agent. */
function modeTo(chat: ComposerChat | undefined): SendTo {
	return chat?.on === true ? "people" : "agent";
}

/** Whom Send other sends to, chat mode on or off (`on`): the other way from the mode's. */
function otherTo(on: boolean): SendTo {
	return on ? "agent" : "people";
}

/** Upload chips as they go in together: in their order, a space between them. */
function spaced(chips: readonly UploadChip[]): (string | MessageChip)[] {
	return chips.flatMap((chip, at) => (at === 0 ? [chip] : [" ", chip]));
}
