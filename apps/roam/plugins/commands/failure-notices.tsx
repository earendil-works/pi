// The notices of commands that failed (target §21, "Commands and keys"): a handler's promise that rejected, or a page
// action's failed `Result` it answered, from a key or a pick in the menu (the base tells the plugin's `CommandMenu`,
// whose `failed` reaches the menu's hold through the facet's channel). Each shows as Elanor's negative `Notice` at the
// bottom of the window, above the page: the command's title and why, in the reader's words (`useErrorText`). It closes
// with its × or on its own after a while; a few at most stay, the newest last.

import { Notice } from "@earendil-works/elanor-react";
import { createPortal, useErrorText, useMessages, useMessageText, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { Commands } from "@earendil-works/pi-roam/v1/web/kit";
import { useEffect } from "react";
import styles from "./failure-notices.module.css";
import { messages } from "./messages.ts";

/** A failure shown: its number (its key), the command (an id, or a menu page's choice by its title) and the error. */
export type Failure = { readonly at: number; readonly command: string; readonly error: unknown };

/** The notices of `failures`; `dismiss` takes one away (its ×, or its time ran out). */
export function FailureNotices({
	failures,
	dismiss,
}: {
	readonly failures: readonly Failure[];
	readonly dismiss: (at: number) => void;
}) {
	if (failures.length === 0) return null;
	return createPortal(
		<div className={styles.notices} data-command-failures="">
			{failures.map((failure) => (
				<FailureNotice dismiss={dismiss} failure={failure} key={failure.at} />
			))}
		</div>,
		document.body,
	);
}

/** How long a notice stays unless closed before. */
const SHOWN_MS = 8_000;

/** How many notices stay at once: the newest. */
export const FAILURES_SHOWN = 3;

/** One failure's notice. */
function FailureNotice({ failure, dismiss }: { readonly failure: Failure; readonly dismiss: (at: number) => void }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const errorText = useErrorText();
	const declared = useRegistry(Commands)?.get(failure.command)?.value;
	const title = declared === undefined ? failure.command : text(declared.title);
	const { at } = failure;
	useEffect(() => {
		const timer = setTimeout(() => dismiss(at), SHOWN_MS);
		return () => clearTimeout(timer);
	}, [at, dismiss]);
	return (
		<Notice.Root
			className={styles.notice}
			data-command-failure={failure.command}
			live
			onClose={() => dismiss(at)}
			semantic="negative"
		>
			<Notice.Icon />
			<Notice.Title>{t("failed", title, errorText(failure.error))}</Notice.Title>
			<Notice.Close aria-label={t("close")} />
		</Notice.Root>
	);
}
