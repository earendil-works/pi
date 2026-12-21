// A problem on the page: its plain words in a notice, and Radius's or pi-env's own words behind Details with a copy
// button, never the main message.

import { CodeSnippet, Collapsible, CopyButton, Notice, Stack } from "@earendil-works/elanor-react";
import type { Problem } from "@earendil-works/pi-roam/v1";
import { useMessages, useMessageText } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./messages.ts";
import styles from "./problem-notice.module.css";

/** The notice for `problem`. */
export function ProblemNotice({ problem }: { readonly problem: Problem }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return (
		<Notice.Root data-radius-problem={problem.message.key} defaultOpen live={false} semantic="negative">
			<Notice.Icon />
			<Notice.Title className={styles.said}>{text(problem.message)}</Notice.Title>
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
