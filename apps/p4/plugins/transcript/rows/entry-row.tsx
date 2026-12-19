// Another plugin's entry kind: drawn by its renderer, else its model message as one by "Someone", else nothing. A
// drawn input (an input the harness placed with the plugin's kind: a page's send, a webhook's news) is a message: its
// bubble, sender line and time the transcript's, by its author, its body the renderer's. Its data is typed by its
// entry kind and never checked here.

import type { JsonValue } from "@earendil-works/p4/v1";
import { drawnInput } from "@earendil-works/p4/v1/harness";
import { type EntryRecord, useRegistry } from "@earendil-works/p4/v1/web";
import { type ReactNode, use, useMemo, useRef, useState } from "react";
import { contentOf, imagesOf, sentAtOf, textOf } from "../content.ts";
import { type EntryRendererEntry, EntryRenderers } from "../contract.web.ts";
import { isRequestReply } from "../live-store.ts";
import { SendersContext, SOMEONE, senderOf } from "../senders.ts";
import { useTranscript } from "../transcript-context.ts";
import { useEntryMotion } from "./entry-motion.ts";
import { Images } from "./images.tsx";
import { UserMessage, UserRow } from "./user-row.tsx";

/** An entry of another plugin's kind. */
export function EntryRow({
	entry,
	expand,
	rowKey,
}: {
	readonly entry: EntryRecord;
	readonly expand?: object | undefined;
	readonly rowKey: string;
}) {
	const renderers = useRegistry(EntryRenderers);
	const { session, conversation, reveals } = useTranscript();
	const [entering] = useState(() => reveals.entering(rowKey));
	const card = useRef<HTMLDivElement>(null);
	const senders = use(SendersContext);
	const Render = renderers?.get(entry.kind)?.value.component;
	const drawn = drawnInput(entry);
	useEntryMotion(card, entering, Render !== undefined && drawn === undefined);
	if (drawn !== undefined) {
		// A drawn input whose plugin draws nothing (gone, not installed): its words, as a person's message is drawn.
		if (Render === undefined) return <UserRow entry={entry} expand={expand} />;
		return (
			<div data-transcript-entry={entry.kind}>
				<UserMessage
					body={<DrawnBody committed={entry} data={drawn.data} kind={entry.kind} Render={Render} />}
					sender={senderOf(drawn.author, senders)}
					sentAt={sentAtOf(entry)}
					text=""
				/>
			</div>
		);
	}
	if (Render !== undefined) {
		return (
			<div ref={card} data-transcript-entry={entry.kind}>
				{/* The renderer was registered for this entry's kind, which types its data. */}
				<Render committed={entry} conversation={conversation} entry={entry as EntryShown} session={session} />
			</div>
		);
	}
	if (entry.model === undefined || isRequestReply(entry.kind)) return null;
	const content = contentOf(entry);
	return (
		<UserMessage
			sender={SOMEONE}
			text={textOf(content)}
			images={<Images images={imagesOf(content)} />}
			expand={expand}
		/>
	);
}

/** An entry as a renderer gets it: its kind and its data (JSON as Durable stores it). */
type EntryShown = { readonly kind: string; readonly data: JsonValue };

/**
 * A drawn input's body by its kind's renderer: its kind with the plugin's own data (the harness keeps the author
 * beside it), one object per entry; `committed` once placed, `undefined` while queued.
 */
export function DrawnBody(props: {
	readonly Render: EntryRendererEntry["component"];
	readonly kind: string;
	readonly data: JsonValue;
	readonly committed: EntryRecord | undefined;
}): ReactNode {
	const { session, conversation } = useTranscript();
	const { Render, kind, data, committed } = props;
	const entry = useMemo((): EntryShown => ({ kind, data }), [kind, data]);
	return <Render committed={committed} conversation={conversation} entry={entry} session={session} />;
}
