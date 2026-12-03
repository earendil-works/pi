// A person's message: Elanor's `Message`, at the end side (the people's side of the conversation), its text with its
// line breaks, its images in a grid, its time.

import { Message } from "@earendil-works/elanor-react";
import { type EntryRecord, useMessages } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { contentOf, imagesOf, textOf } from "../content.ts";
import { messages } from "../messages.ts";
import { Images } from "./images.tsx";

/** A user entry's message. */
export function UserRow({ entry }: { readonly entry: EntryRecord }) {
	const { t } = useMessages(messages);
	const content = contentOf(entry);
	const at = (entry.model?.[0] as { timestamp?: number } | undefined)?.timestamp;
	return (
		<UserMessage
			label={t("personMessage")}
			text={textOf(content)}
			images={<Images images={imagesOf(content)} />}
			time={at === undefined ? undefined : t("time", at, Date.now())}
			at={at}
		/>
	);
}

/** A message bubble at the end side: its text, images, time and an optional footer (a queued one's note). */
export function UserMessage(props: {
	readonly label: string;
	readonly text: string;
	readonly images?: ReactNode;
	readonly time?: string | undefined;
	readonly at?: number | undefined;
	readonly pending?: boolean;
	readonly footer?: string;
}) {
	return (
		<Message.Root
			align="end"
			aria-label={props.label}
			time={props.time}
			pending={props.pending}
			data-transcript-user=""
		>
			<Message.Bubble>
				<Message.Text style={{ whiteSpace: "pre-wrap" }}>{props.text}</Message.Text>
				{props.images}
				<Message.Info>
					<Message.Status />
					{props.time === undefined ? null : <Message.Time dateTime={new Date(props.at!).toISOString()} />}
				</Message.Info>
			</Message.Bubble>
			{props.footer === undefined ? null : <Message.Footer>{props.footer}</Message.Footer>}
		</Message.Root>
	);
}
