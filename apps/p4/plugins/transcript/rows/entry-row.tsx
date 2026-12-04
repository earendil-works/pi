// Another plugin's entry kind: drawn by its renderer (`entryRenderer`, the first by plugin name), else its model
// message as a message by someone the transcript doesn't know ("Someone"), else nothing. Its data is typed by its entry
// kind and never checked here.

import { type EntryRecord, useRegistry } from "@earendil-works/p4/v1/web";
import { contentOf, imagesOf, textOf } from "../content.ts";
import { EntryRenderers, type MessageSender } from "../contract.web.ts";
import { useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import { UserMessage } from "./user-row.tsx";

/** Who sent another plugin's message, for a transcript that can't read its data: a person it doesn't know. */
const SOMEONE: MessageSender = { kind: "person", name: undefined };

/** An entry of another plugin's kind. */
export function EntryRow({ entry }: { readonly entry: EntryRecord }) {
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
	return <UserMessage sender={SOMEONE} text={textOf(content)} images={<Images images={imagesOf(content)} />} />;
}
