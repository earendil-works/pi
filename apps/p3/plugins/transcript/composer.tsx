// The composer (`Composer` of contract.web.tsx) on Elanor's Composer (Max's Composer spec): words and chips (mentions,
// long pastes, quoted answers) in one field; the placing view quotes into it through its handle (`ComposerHandle`).
// Enter sends and Shift+Enter adds a line; on a touch screen Enter adds a line and only the send button sends. While
// the agent works and the field is empty, Stop replaces Send, and Escape stops. The draft is per person and draft key
// (draft.ts); a reload of the plugin or the page keeps it. A send empties the field at once, so one can go on writing;
// a refused one comes back before what was written since, with the reason above the field (also for a send started
// elsewhere: `sending`).

import {
	announce,
	Composer,
	type ComposerActions,
	type ComposerSubmitDetails,
	IconButton,
} from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT, Me } from "@earendil-works/p3/v1";
import { CloseIcon, ErrorIcon, useHold, useLive, useMessages, useWatch, WarningIcon } from "@earendil-works/p3/v1/web";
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
	useSyncExternalStore,
} from "react";
// Other plugins' web contracts by path, never through `/v1/web` (see `session-view.tsx`).
import { useErrorText } from "../things/contract.web.tsx";
import {
	chipDeletion,
	chipSelectable,
	type Message,
	type MessageChip,
	pastedValue,
	quotedValue,
	renderChip,
	spokenLabel,
	toText,
} from "./chips.tsx";
import styles from "./composer.module.css";
import { type ComposerProps, REFUSED_WITH_NOTICE } from "./contract.web.tsx";
import { type DraftStore, useDraftStore } from "./draft.ts";
import { messages } from "./messages.ts";
import { MessageSuggestions } from "./suggestions.tsx";

/** The composer, rendered once the person is known: the draft is theirs. */
export function MessageComposer(props: ComposerProps) {
	const me = useWatch(useLive(useHold(Me, {}))?.me);
	return me?.kind === "person" ? <PersonComposer {...props} person={me.id} /> : null;
}

/**
 * `person`'s composer. The placing view renders it again on each change of its own (each piece of a streaming answer)
 * with new `send` and `stop` functions. Those are read when used, and the field, prompt and suggestions are memoized,
 * so such a render reaches only the view's footer.
 */
function PersonComposer(props: ComposerProps & { readonly person: string }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	// Can change while mounted (a tablet's keyboard attached).
	const touch = useSyncExternalStore(subscribeTouch, isTouch);
	const store = useDraftStore(props.person, props.draft);
	const actions = useRef<ComposerActions<MessageChip>>(null);
	// The latest props for the handlers below, so the handlers keep their identity and the memoized parts do not render.
	const latest = useRef({ props, errorText });
	useLayoutEffect(() => {
		latest.current = { props, errorText };
	});
	const stoppable = props.stop !== undefined;
	const stop = useCallback(() => {
		const { props, errorText } = latest.current;
		void props.stop?.(BACKGROUND_CONTEXT).catch((error: unknown) => store.failed(errorText(error)));
	}, [store]);
	const onSubmit = useCallback(
		(message: Message, details: ComposerSubmitDetails) => {
			// Enter submits even when the send button is disabled: drop an empty message here.
			const text = toText(message).trim();
			if (text === "") return;
			if (details.event?.type === "click") {
				// A tap on Send closes a phone's keyboard (spec row). Pressed with a keyboard, Send turns disabled as the
				// field empties, so the focus goes back to the text.
				if (touch) actions.current?.blur();
				else actions.current?.focus({ at: "end" });
			}
			actions.current?.clearHistory();
			store.sent();
			const { props, errorText } = latest.current;
			props.notice?.onClose();
			void props
				.send(text, BACKGROUND_CONTEXT)
				.catch((error: unknown) =>
					store.refused(message, error === REFUSED_WITH_NOTICE ? undefined : errorText(error)),
				);
		},
		[store, touch],
	);
	const { sending } = props;
	useEffect(() => {
		if (sending === undefined || !store.take(sending.sent)) return;
		void sending.sent.catch((error: unknown) => store.refused([sending.text], latest.current.errorText(error)));
	}, [sending, store]);
	// Not on a touch screen: the focus would raise the keyboard unasked.
	const focusText = useCallback(() => {
		if (!touch) actions.current?.focus({ at: "caret" });
	}, [touch]);
	useImperativeHandle(
		props.ref,
		() => ({
			quote: (quote) => {
				const composer = actions.current;
				if (composer === null) return;
				const value = quotedValue(quote, composer.getValue());
				if (value.length > 0) composer.insert(value, { startLine: true });
				// Not `focusText`: focus on a touch screen too, as the person asked to reply (spec, "Focus and keyboard").
				composer.focus({ at: "caret" });
			},
		}),
		[],
	);
	const onClose = useCallback(() => {
		store.dismiss();
		focusText();
	}, [store, focusText]);
	const field = useMemo(
		() => (
			<Composer.InputGroup data-composer-field="">
				<Composer.Prompt aria-label={t("message")} data-message="" placeholder={t("placeholder")} />
				<Composer.Controls className={styles.controls}>
					<SendOrStop stop={stoppable ? stop : undefined} />
				</Composer.Controls>
			</Composer.InputGroup>
		),
		[t, stoppable, stop],
	);
	const { footer, workspace, notice } = props;
	const suggestions = useMemo(() => <MessageSuggestions workspace={workspace} />, [workspace]);
	const content = useMemo(
		() => (
			<>
				<Composer.Panel
					className={styles.panel}
					data-composer=""
					onKeyDown={(event) => {
						// Handled on bubbling: an open popup (the suggestions) takes Escape first and prevents it.
						if (event.key !== "Escape" || event.defaultPrevented || latest.current.props.stop === undefined)
							return;
						event.preventDefault();
						stop();
					}}
				>
					<Composer.Header>
						{notice === undefined ? null : (
							<Notice
								notice={{
									kind: "event",
									text: notice.text,
									onClose: () => {
										notice.onClose();
										focusText();
									},
								}}
							/>
						)}
						<DraftNotices onClose={onClose} store={store} />
					</Composer.Header>
					{field}
					{footer === undefined ? null : <Composer.Footer data-composer-footer="">{footer}</Composer.Footer>}
				</Composer.Panel>
				{suggestions}
			</>
		),
		[field, footer, notice, suggestions, store, stop, onClose, focusText],
	);
	return (
		<DraftRoot actions={actions} draft={props.draft} onSubmit={onSubmit} store={store} touch={touch}>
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
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { store, actions } = props;
	const value = useSyncExternalStore(store.subscribe, () => store.read().value);
	const describe = (chip: MessageChip): string => {
		switch (chip.kind) {
			case "mention":
				return t(chip.party);
			case "paste":
				return t("pastedText");
			case "quote":
				return t("quotedResponse");
		}
	};
	// biome-ignore lint/correctness/useExhaustiveDependencies: focused once, when the composer comes.
	useEffect(() => {
		// Not on a touch screen: the focus would raise the keyboard unasked.
		if (!props.touch) actions.current?.focus({ at: "end" });
	}, []);
	return (
		<Composer.Root<MessageChip>
			actionsRef={actions}
			chipDeletion={chipDeletion}
			chipSelectable={chipSelectable}
			getChipDescription={describe}
			getChipRemovedMessage={(chip) => t("chipRemoved", spokenLabel(chip))}
			getChipSelectedMessage={(chip, key) => t("chipSelected", spokenLabel(chip), describe(chip), key)}
			getPastedValue={(text) => pastedValue(text, (lines) => t("lines", lines))}
			historyKey={props.draft}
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
	);
});

/** Stop while the agent works and nothing is written (a press meant for Stop never sends), else Send. */
function SendOrStop({ stop }: { readonly stop: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const { empty } = Composer.useStatus();
	return stop !== undefined && empty ? (
		<Composer.Stop aria-label={t("stop")} data-stop="" key="stop" onClick={stop} />
	) : (
		<Composer.Submit aria-label={t("send")} data-send="" disabled={empty} key="send" />
	);
}

/** The notices above the field for draft `store`: the draft not saved, the last failure. */
function DraftNotices({ store, onClose }: { readonly store: DraftStore; readonly onClose: () => void }) {
	const { t } = useMessages(messages);
	const unsaved = useSyncExternalStore(store.subscribe, () => store.read().unsaved);
	const failure = useSyncExternalStore(store.subscribe, () => store.read().failure);
	return (
		<>
			{unsaved ? <Notice notice={{ kind: "state", text: t("draftNotSaved") }} /> : null}
			{failure === undefined ? null : <Notice notice={{ kind: "event", text: failure, onClose }} />}
		</>
	);
}

/**
 * A notice above the field, standing in for a Notice Elanor does not have yet. An event (a refused send) is negative,
 * has a × and stays until closed or the next send; a state (the draft not saved) is a warning without a × and stays
 * while the state holds.
 */
type NoticeOf =
	| { readonly kind: "event"; readonly text: string; readonly onClose: () => void }
	| { readonly kind: "state"; readonly text: string };

/** One notice: an event is an alert, announced at once; a state is announced politely after it renders. */
function Notice({ notice }: { readonly notice: NoticeOf }) {
	const { t } = useMessages(messages);
	const element = useRef<HTMLDivElement>(null);
	const { kind, text } = notice;
	useEffect(() => {
		// Most screen readers skip a live region that mounts with its text, so the state is announced after it renders.
		if (kind === "state" && element.current !== null) announce(text, element.current, "polite");
	}, [kind, text]);
	return (
		<div
			className={styles.notice}
			data-composer-notice={notice.kind === "event" ? "negative" : "warning"}
			ref={element}
			role={notice.kind === "event" ? "alert" : undefined}
		>
			{notice.kind === "event" ? (
				<ErrorIcon className={styles.noticeIcon} />
			) : (
				<WarningIcon className={styles.noticeIcon} />
			)}
			<span className={styles.noticeText}>{text}</span>
			{notice.kind === "event" ? (
				<IconButton aria-label={t("close")} className={styles.noticeClose} onClick={notice.onClose}>
					<CloseIcon />
				</IconButton>
			) : null}
		</div>
	);
}

/** A touch screen: no hardware keyboard, and focusing the field raises the on-screen one. */
const TOUCH = "(pointer: coarse)";

/** Calls `changed` when `TOUCH` starts or stops matching; one function, so React subscribes once. */
function subscribeTouch(changed: () => void): () => void {
	const query = matchMedia(TOUCH);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}

function isTouch(): boolean {
	return matchMedia(TOUCH).matches;
}
