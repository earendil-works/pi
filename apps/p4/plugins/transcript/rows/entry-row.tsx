// Another plugin's entry kind: drawn by its renderer (`entryRenderer`, the first by plugin name), else its model
// message as a person's message, else nothing. Its data is typed by its entry kind and never checked here.

import { type EntryRecord, useMessages, useRegistry } from "@earendil-works/p4/v1/web";
import { contentOf, imagesOf, textOf } from "../content.ts";
import { EntryRenderers } from "../contract.web.ts";
import { messages } from "../messages.ts";
import { useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import { UserMessage } from "./user-row.tsx";

/** An entry of another plugin's kind. */
export function EntryRow({ entry }: { readonly entry: EntryRecord }) {
	const { t } = useMessages(messages);
	const renderers = useRegistry(EntryRenderers);
	const { session, conversation } = useTranscript();
	const Render = renderers?.get(entry.kind)?.value.Render;
	if (Render !== undefined) {
		return (
			<div data-transcript-entry={entry.kind}>
				{/* The renderer was registered for this entry's kind, which types its data. */}
				<Render entry={entry as EntryRecord & { data: never }} session={session} conversation={conversation} />
			</div>
		);
	}
	if (entry.model === undefined) return null;
	const content = contentOf(entry);
	return (
		<UserMessage label={t("personMessage")} text={textOf(content)} images={<Images images={imagesOf(content)} />} />
	);
}
