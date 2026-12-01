// The composer (`Composer` of `contract.web.tsx`), on Elanor's Composer (Max's Composer spec): the message's words and
// chips (mentions, long pastes) in one field, sent with Enter (Shift+Enter for a new line; on a touch screen Enter adds
// a line and the send button sends) or the send button; while the agent works, the stop button in its place while
// nothing is written, and Escape. `@` suggests the workspace's people and its agent. The draft is the person's, per
// draft key (`draft.ts`): a reload of the plugin or the page keeps it. A send leaves the composer at once, so one goes
// on writing; one that is refused comes back before what was written since, and the composer says why above the field
// (also one sent for the draft from elsewhere: `sending`).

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
	renderChip,
	toText,
} from "./chips.tsx";
import styles from "./composer.module.css";
import type { ComposerProps } from "./contract.web.tsx";
import { type DraftStore, useDraftStore } from "./draft.ts";
import { messages } from "./messages.ts";
import { MessageSuggestions } from "./suggestions.tsx";

/** The composer, once the page knows who the person is: the draft is theirs. */
export function MessageComposer(props: ComposerProps) {
	const me = useWatch(useLive(useHold(Me, {}))?.me);
	return me?.kind === "person" ? <PersonComposer {...props} person={me.id} /> : null;
}

/**
 * Person `person`'s composer. The placing view renders it again with each change of its own (each piece of a
 * streaming answer), with new `send` and `stop` functions: they are read when used, and the field, the prompt and the
 * suggestions are made once, so such a render reaches only the footer the view gave.
 */
function PersonComposer(props: ComposerProps & { readonly person: string }) {
	const { t } = useMessages(messages);
	const errorText = useErrorText();
	// Whether the page is used by touch, followed as it changes (a tablet's keyboard attached).
	const touch = useSyncExternalStore(subscribeTouch, isTouch);
	const store = useDraftStore(props.person, props.draft);
	const actions = useRef<ComposerActions<MessageChip>>(null);
	// What the last render gave, for the handlers below: they stay the same functions, so nothing they reach renders.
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
			// Enter submits without the send button's check: an empty message is not sent.
			const text = toText(message).trim();
			if (text === "") return;
			if (details.event?.type === "click") {
				// A tap on Send closes a phone's keyboard (the spec's row); pressed with a keyboard, Send turns disabled as
				// the field empties: the focus goes back to the text, to go on writing.
				if (touch) actions.current?.blur();
				else actions.current?.focus({ at: "end" });
			}
			actions.current?.clearHistory();
			store.sent();
			const { props, errorText } = latest.current;
			void props.send(text, BACKGROUND_CONTEXT).catch((error: unknown) => store.refused(message, errorText(error)));
		},
		[store, touch],
	);
	const { sending } = props;
	useEffect(() => {
		if (sending === undefined || !store.take(sending.sent)) return;
		void sending.sent.catch((error: unknown) => store.refused([sending.text], latest.current.errorText(error)));
	}, [sending, store]);
	const onClose = useCallback(() => {
		store.dismiss();
		// Back to writing where it was; on a touch screen the focus would raise the keyboard unasked.
		if (!touch) actions.current?.focus({ at: "caret" });
	}, [store, touch]);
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
	const { footer, workspace } = props;
	const suggestions = useMemo(() => <MessageSuggestions workspace={workspace} />, [workspace]);
	const content = useMemo(
		() => (
			<>
				<Composer.Panel
					className={styles.panel}
					data-composer=""
					onKeyDown={(event) => {
						// Bubbling: whatever is open in the composer (the suggestions) takes Escape first, preventing it.
						if (event.key !== "Escape" || event.defaultPrevented || latest.current.props.stop === undefined)
							return;
						event.preventDefault();
						stop();
					}}
				>
					<Composer.Header>
						<DraftNotices onClose={onClose} store={store} />
					</Composer.Header>
					{field}
					{footer === undefined ? null : <Composer.Footer data-composer-footer="">{footer}</Composer.Footer>}
				</Composer.Panel>
				{suggestions}
			</>
		),
		[field, footer, suggestions, store, stop, onClose],
	);
	return (
		<DraftRoot actions={actions} draft={props.draft} onSubmit={onSubmit} store={store} touch={touch}>
			{content}
		</DraftRoot>
	);
}

/**
 * The composer's root over the draft `store`: typing renders only it and the prompt, never `children`, which the
 * composer made.
 */
const DraftRoot = memo(function DraftRoot(props: {
	readonly store: DraftStore;
	/** The draft's key: its own undo history. */
	readonly draft: string;
	readonly touch: boolean;
	readonly actions: RefObject<ComposerActions<MessageChip> | null>;
	readonly onSubmit: (message: Message, details: ComposerSubmitDetails) => void;
	readonly children: ReactNode;
}) {
	const { t } = useMessages(messages);
	const { store, actions } = props;
	const value = useSyncExternalStore(store.subscribe, () => store.read().value);
	// biome-ignore lint/correctness/useExhaustiveDependencies: focused once, when the composer comes.
	useEffect(() => {
		// With a keyboard one can start typing at once; on a touch screen the focus would raise the keyboard unasked.
		if (!props.touch) actions.current?.focus({ at: "end" });
	}, []);
	return (
		<Composer.Root<MessageChip>
			actionsRef={actions}
			chipDeletion={chipDeletion}
			chipSelectable={chipSelectable}
			getChipDescription={(chip) => (chip.kind === "mention" ? t(chip.party) : t("pastedText"))}
			getPastedValue={(text) => pastedValue(text, (lines) => t("lines", lines))}
			historyKey={props.draft}
			onSubmit={props.onSubmit}
			onValueChange={store.edit}
			renderChip={renderChip}
			// With no keyboard to send with, Enter adds a line on a touch screen; the send button sends.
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

/** What the composer says about draft `store` above the field: that it is not saved, and why a send failed. */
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
 * What the composer has to say above the field (Elanor has no Notice yet: this stands in for it): an event (a refused
 * send), negative, with a ×, until it is closed or the next send; a state (the draft not saved), a warning, without
 * one, until the state goes.
 */
type NoticeOf =
	| { readonly kind: "event"; readonly text: string; readonly onClose: () => void }
	| { readonly kind: "state"; readonly text: string };

/** One notice (see `NoticeOf`): an event is announced at once (an alert); a state politely, once it is there. */
function Notice({ notice }: { readonly notice: NoticeOf }) {
	const { t } = useMessages(messages);
	const element = useRef<HTMLDivElement>(null);
	const { kind, text } = notice;
	useEffect(() => {
		// Most screen readers do not read a live region that comes with its text: the state is said once it is there.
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

/** A touch screen: no keyboard to send with, and a focus that raises one. */
const TOUCH = "(pointer: coarse)";

/** Calls `changed` when `TOUCH` starts or stops matching; one function, so React subscribes once. */
function subscribeTouch(changed: () => void): () => void {
	const query = matchMedia(TOUCH);
	query.addEventListener("change", changed);
	return () => query.removeEventListener("change", changed);
}

/** Whether `TOUCH` matches now. */
function isTouch(): boolean {
	return matchMedia(TOUCH).matches;
}
