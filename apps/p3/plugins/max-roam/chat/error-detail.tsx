// A notice about an error, made from the error's own text (error-words.ts). Its title is the provider's own sentence:
// what went wrong is the provider's to say, and it says it for people, often with what to do. The application adds
// only what it knows for certain: what it was doing ("Compaction failed: …"), what it does about it ("Trying again in
// 8s: …"), and that a context was too long, which the provider layer itself determines. Behind the title, closed
// until asked for: the rest of a long message, and the error's codes (status, the provider's name for it, the
// request's ID) for looking it up or passing it on.

import { Button } from "@earendil-works/elanor-react";
import { ErrorIcon } from "@earendil-works/p3/v1/web";
import { type ComponentType, useMemo } from "react";
import { Notice } from "../ui/index.ts";
import styles from "./chat.module.css";
import { errorWords } from "./error-words.ts";
import { isOverflowErrorText } from "./overflow.ts";

/**
 * Whether an error's text says that the context was too long for the model, as the provider layer tells it (the same
 * check that makes the server compact a conversation and try again).
 */
// PORT: pi-ai's `isContextOverflow` may not be imported at runtime here; its error-message check is ./overflow.ts.
const overflowed = (raw: string): boolean => isOverflowErrorText(raw);

/** A title quotes at most this much of an error's message (characters): its first sentence, if the whole is longer. */
const TITLE_AT_MOST = 140;

/** What the application says of a context that was too long: the one kind of error whose meaning it is told. */
const TOO_LONG = "The conversation is too long for the model";
const TOO_LONG_NEXT = "Compact the context or start a new one, then send again.";

/** The part of `message` a title quotes: all of it, or its first sentence; nothing when even that is too long. */
function quoted(message: string): string | undefined {
	if (message.length <= TITLE_AT_MOST) return message;
	const first = /^.*?[.!?](?=\s)/.exec(message)?.[0];
	return first && first.length <= TITLE_AT_MOST ? first : undefined;
}

export function ErrorNotice({
	text,
	happened,
	lead,
	note,
	semantic = "negative",
	active = false,
	icon: Icon = ErrorIcon,
	onRetry,
}: {
	/** The error's own text, as it came; absent when there is none. */
	text: string | undefined;
	/** What happened, in the application's words: the title when the error has no words of its own to quote. */
	happened: string;
	/** What the application was doing or does about it, before the quoted words: "Compaction failed". */
	lead?: string | undefined;
	/** More in the application's own words, behind the title. */
	note?: string | undefined;
	semantic?: "warning" | "negative" | undefined;
	active?: boolean | undefined;
	icon?: ComponentType | undefined;
	/** Asks the model again: its button at the end of the title's line. */
	onRetry?: (() => void) | undefined;
}) {
	const read = useMemo(() => (text?.trim() ? errorWords(text) : undefined), [text]);
	const tooLong = useMemo(() => text !== undefined && overflowed(text), [text]);
	const quote = tooLong ? TOO_LONG : read?.readable ? quoted(read.message) : undefined;
	// After a lead, the application's own words go on in the same sentence; a provider's are quoted as they are.
	const after = tooLong ? TOO_LONG.charAt(0).toLowerCase() + TOO_LONG.slice(1) : quote;
	const title = quote ? (lead ? `${lead}: ${after}` : quote) : (lead ?? happened);
	// The error's own message, when the title does not already have all of it.
	const message = read && quote !== read.message ? read.message : undefined;
	const more = tooLong || note !== undefined || message !== undefined || (read?.codes.length ?? 0) > 0;
	return (
		<Notice.Root semantic={semantic} active={active}>
			<Icon />
			{more ? <Notice.Trigger>{title}</Notice.Trigger> : <Notice.Title>{title}</Notice.Title>}
			{onRetry && (
				<Notice.Actions>
					<Button hierarchy="tertiary" semantic="negative" onClick={onRetry}>
						Try again
					</Button>
				</Notice.Actions>
			)}
			{more && (
				<Notice.Panel>
					{tooLong && <p>{TOO_LONG_NEXT}</p>}
					{note && <p>{note}</p>}
					{message && <p>{message}</p>}
					{read && read.codes.length > 0 && <p className={styles.errorCodes}>{read.codes.join(" · ")}</p>}
				</Notice.Panel>
			)}
		</Notice.Root>
	);
}
