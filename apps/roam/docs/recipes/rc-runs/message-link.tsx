// A link to a person's message, below it: to copy, or to open the session at that message.
import { ButtonLink } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type MessageFootProps, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/**
 * The link to message `entry` where a person wrote it, by the app that draws sessions; nothing under an agent's or a
 * plugin's message, or where no app gives links to messages.
 */
export function MessageLink({ session, conversation, entry, author }: MessageFootProps) {
	const { t } = useMessages(messages);
	if (author?.kind !== "person") return null;
	return (
		<TranscriptEntryLink session={session} conversation={conversation} entry={entry}>
			{(href) => (
				<ButtonLink data-runs-link={entry} density="compact" hierarchy="tertiary" href={href}>
					{t("link")}
				</ButtonLink>
			)}
		</TranscriptEntryLink>
	);
}
