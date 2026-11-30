// Messages as the person reads them on the page (decision 65: everything that reaches the UI is a message): any
// plugin's message as text in the page's language, what a failed call says (the message the server sent with it),
// and that message read off an error, a trust boundary (it came over a link).

import {
	hostLanguage,
	type Language,
	type MessageData,
	type TranslationIndex,
	Translations,
} from "@earendil-works/p4/v1";
import { useHost, useRegistry } from "@earendil-works/p4/v1/web";
import { useSyncExternalStore } from "react";

/**
 * A message of any plugin (a tick's label, a denial) as text in the page's language: the catalogs plugins contribute,
 * tried along the language's chain (`pt-BR`, `pt`), then the namespace's first (the first only, before the page
 * follows a language), each for the key (a catalog may be partial); a key no catalog has shows as itself.
 */
export function useMessageText(): (message: MessageData) => string {
	const state = hostLanguage(useHost());
	const language = useSyncExternalStore(state.subscribe, state.read, state.read);
	const contributed = useRegistry(Translations);
	return (message) => messageText(message, language, contributed);
}

/**
 * `message` as text in `language` (`undefined`: none followed yet) from its catalogs, or from `contributed` (the
 * registry's) before the page follows a language: along the language's chain, then the namespace's first catalog; a
 * key no catalog has as itself.
 */
export function messageText(
	{ namespace, key, params }: MessageData,
	language: Language | undefined,
	contributed: TranslationIndex | undefined,
): string {
	const catalogs = (language?.translations ?? contributed)?.catalogs.get(namespace);
	// A catalog may be partial: a key it lacks falls back along the chain, then to the namespace's first catalog.
	const tried = [...(language?.chain ?? []).map((locale) => catalogs?.get(locale)), catalogs?.values().next().value];
	for (const catalog of tried) {
		const value = catalog?.value.messages[key];
		if (value === undefined) continue;
		// A catalog's value is a text or a function of the message's params (`defineMessages`).
		return typeof value === "string" ? value : (value as (...args: readonly unknown[]) => string)(...params);
	}
	return key;
}

/** What a failed call says to the person: the message the server sent with it, else the error's own text. */
export function useErrorText(): (error: unknown) => string {
	const text = useMessageText();
	return (error) => {
		const message = messageOf(error);
		if (message !== undefined) return text(message);
		return error instanceof Error ? error.message : String(error);
	};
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
