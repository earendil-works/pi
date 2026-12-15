// Another plugin's entry kind: drawn by its renderer, else its model message as one by "Someone", else nothing. A
// drawn input (an input the harness placed with the plugin's kind: a page's send, a webhook's news) is a message: its
// bubble, sender line and time the transcript's, by its author, its body the renderer's. Its data is typed by its
// entry kind and never checked here.

import { epochOf } from "@earendil-works/p4/v1";
import { drawnData, inputAuthor } from "@earendil-works/p4/v1/harness";
import { type EntryRecord, useRegistry } from "@earendil-works/p4/v1/web";
import { type ComponentType, type ReactNode, use, useMemo } from "react";
import { contentOf, imagesOf, textOf } from "../content.ts";
import { type EntryRendererProps, EntryRenderers } from "../contract.web.ts";
import { SendersContext, SOMEONE, senderOf } from "../senders.ts";
import { useTranscript } from "../transcript-context.ts";
import { Images } from "./images.tsx";
import { UserMessage, UserRow } from "./user-row.tsx";

/** A renderer as the registry keeps it, its data erased. */
export type Renderer = ComponentType<EntryRendererProps<never>>;

/** An entry of another plugin's kind. */
export function EntryRow({ entry }: { readonly entry: EntryRecord }) {
	const renderers = useRegistry(EntryRenderers);
	const { session, conversation } = useTranscript();
	const Render = renderers?.get(entry.kind)?.value.component as Renderer | undefined;
	const author = inputAuthor(entry);
	if (author !== undefined) {
		// A drawn input whose plugin draws nothing (gone, not installed): its words, as a person's message is drawn.
		if (Render === undefined) return <UserRow entry={entry} />;
		const timestamp = (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp;
		return (
			<div data-transcript-entry={entry.kind}>
				<UserMessage
					body={<DrawnBody Render={Render} entry={entry} />}
					sender={senderOf(author, use(SendersContext))}
					sentAt={timestamp === undefined ? undefined : epochOf(timestamp)}
					text=""
				/>
			</div>
		);
	}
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

/**
 * A drawn input's body by its kind's renderer: the entry with the plugin's own data (the harness keeps the author
 * beside it), one object per entry.
 */
export function DrawnBody(props: {
	readonly Render: Renderer;
	readonly entry: { readonly kind: string; readonly data?: unknown };
}): ReactNode {
	const { session, conversation } = useTranscript();
	const { Render, entry } = props;
	// Cast: the renderer reads its kind's data; a drawn input's is the plugin's, as `inputDraft` placed it.
	const shown = useMemo(() => ({ ...entry, data: drawnData(entry) }) as EntryRecord & { data: never }, [entry]);
	return <Render entry={shown} session={session} conversation={conversation} />;
}
