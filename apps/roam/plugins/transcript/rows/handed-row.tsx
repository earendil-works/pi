// The reader's message handed into the conversation (`handed-sends.tsx`: a new session's first one), on its way: faded
// as a queued one, no time, its note saying how far it went (its files uploading, then sending).

import type { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { toParts } from "../chips.tsx";
import type { ShownMention } from "../content.ts";
import { useHandedRow } from "../handed-sends.tsx";
import { messages } from "../messages.ts";
import { UserMessage } from "./user-row.tsx";

/** Handed send `id`'s message while it is on its way (nothing once it settled). */
export function HandedRow({ id }: { readonly id: string }) {
	const { t } = useMessages(messages);
	const row = useHandedRow(id);
	const message = row?.message;
	const said = useMemo(() => (message === undefined ? undefined : placed(toParts(message))), [message]);
	if (row === undefined || said === undefined) return null;
	return (
		<div data-transcript-handed-row={id}>
			<UserMessage
				footer={row.uploading ? t("handedUploading") : t("handedSending")}
				mentions={said.mentions}
				pending
				sender={READER}
				text={said.text}
			/>
		</div>
	);
}

const READER = { kind: "reader" } as const;

/** The said text `parts` make and their mentions at their places in it, as the worker will store them. */
function placed(parts: readonly SendPart[]): { readonly text: string; readonly mentions: readonly ShownMention[] } {
	let text = "";
	const mentions: ShownMention[] = [];
	for (const part of parts) {
		if (typeof part === "string") {
			text += part;
			continue;
		}
		const words = `@${part.label}`;
		mentions.push({
			type: part.type,
			subject: part.subject,
			label: part.label,
			at: text.length,
			end: text.length + words.length,
		});
		text += words;
	}
	return { text, mentions };
}
