// Messages as the person reads them on the page (decision 65: everything that reaches the UI is a message): any
// plugin's message as text in the page's language, what a failed call says (the message the server sent with it),
// and that message read off an error, a trust boundary (it came over a link).

import { hostLanguage, type Language, type MessageData, renderMessage, thingsMessages } from "@earendil-works/p4/v1";
import { useHost } from "@earendil-works/p4/v1/web";
import { useCallback, useSyncExternalStore } from "react";

/**
 * A message of any plugin (a tick's label, a denial) as text in the page's language, rendered as its plugin renders it
 * (Chord's `renderMessage`); its key until the page follows a language. One function per language, so a component
 * that passes it (or what is built on it, `useAction`'s `run`) on keeps its children's props.
 */
export function useMessageText(): (message: MessageData) => string {
	const state = hostLanguage(useHost());
	const language = useSyncExternalStore(state.subscribe, state.read, state.read);
	return useCallback((message: MessageData) => messageText(message, language), [language]);
}

/** `message` as text in `language` (Chord's `renderMessage`), or its key while no language is followed yet. */
export function messageText(message: MessageData, language: Language | undefined): string {
	return language === undefined ? message.key : renderMessage(message, language);
}

/**
 * What a failed call says to the person: the message the server sent with it, else the error's own text, else (a value
 * whose text can't be read: `Object.create(null)`, a throwing `message` getter) "Something went wrong.". Never throws,
 * so a call answering a refusal always settles. One function per language, as `useMessageText`'s.
 */
export function useErrorText(): (error: unknown) => string {
	const text = useMessageText();
	return useCallback(
		(error: unknown) => {
			// Anything may be thrown (a trust boundary): a value with no `toString`, a `message` or `details` getter that
			// throws. Reading it fails into the fallback words.
			try {
				const message = messageOf(error);
				if (message !== undefined) return text(message);
				return error instanceof Error ? error.message : String(error);
			} catch {
				return text(thingsMessages.message("unknownError"));
			}
		},
		[text],
	);
}

/**
 * The message the server sent with an error (`details.message`, as data: a denial's, a refused call's), if it sent
 * one of a message's shape (a trust boundary: an error from the server): a namespace, a key, and its params.
 */
export function messageOf(error: unknown): MessageData | undefined {
	const details: unknown =
		typeof error === "object" && error !== null && "details" in error ? error.details : undefined;
	const message =
		typeof details === "object" && details !== null && "message" in details ? details.message : undefined;
	if (typeof message !== "object" || message === null) return undefined;
	const { namespace, key, params } = message as Record<string, unknown>;
	return typeof namespace === "string" && typeof key === "string" && Array.isArray(params)
		? (message as MessageData)
		: undefined;
}
