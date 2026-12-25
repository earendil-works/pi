// A link to a message, below it: to copy, or to open the session at that message.
import { ButtonLink } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type MessageFootProps, TranscriptEntryLink } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

/** The link to message `entry`, by the app that draws sessions; nothing where no app gives links to messages. */
export function MessageLink({ session, conversation, entry }: MessageFootProps) {
	const { t } = useMessages(messages);
	return (
		<TranscriptEntryLink session={session} conversation={conversation} entry={entry}>
			{(href) => (
				<ButtonLink data-turns-link={entry} density="compact" hierarchy="tertiary" href={href}>
					{t("link")}
				</ButtonLink>
			)}
		</TranscriptEntryLink>
	);
}
