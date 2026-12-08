// A problem on the page: its plain words in a notice, and Radius's or pi-env's own words behind Details with a copy
// button, never the main message. Also what a failed call to the server is as a problem (`problemFrom`). Shared by the
// Make form and Settings.

import { CodeSnippet, Collapsible, CopyButton, Notice, Stack } from "@earendil-works/elanor-react";
import { messageOf, useMessages, useMessageText } from "@earendil-works/p4/v1/web";
import type { Problem } from "./contract.ts";
import { messages } from "./messages.ts";

/** The notice for `problem`. */
export function ProblemNotice({ problem }: { readonly problem: Problem }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (
		<Notice.Root data-radius-problem={problem.message.key} defaultOpen live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title>{text(problem.message)}</Notice.Title>
			{problem.details === "" ? null : (
				<Notice.Detail>
					<Collapsible.Root>
						<Collapsible.Trigger data-radius-details-toggle>{t("details")}</Collapsible.Trigger>
						<Collapsible.Panel>
							<Stack align="start" gap="xxSmall">
								<CodeSnippet data-radius-details>{problem.details}</CodeSnippet>
								<CopyButton aria-label={t("details")} copiedLabel={t("copied")} value={problem.details} />
							</Stack>
						</Collapsible.Panel>
					</Collapsible.Root>
				</Notice.Detail>
			)}
		</Notice.Root>
	);
}

/** A failed call's error as a problem: the plugin's own (its message and details), else "couldn't" with its words. */
export function problemFrom(error: unknown): Problem {
	const words = error instanceof Error ? error.message : String(error);
	// The error crossed the link: its details are the server's, read as they came.
	const details = (error as { readonly details?: { readonly details?: unknown } }).details?.details;
	return {
		message: messageOf(error) ?? messages.message("radiusFailed"),
		details: typeof details === "string" ? details : words,
	};
}
