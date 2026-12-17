// Sending the board to the agent, as a document's comments go to it: the bar's Send opens a note under it, and Send
// there delivers what the view shows (its region) with the note to the main agent of the session the board lives in
// (`send`); a refusal (no session, no right to prompt its agent) says why under the note. In the transcript the
// person's message draws the board's chip and the note (`CanvasSendBody`), the transcript drawing the bubble and whose
// it is.

import { Button, IconButton, TextArea } from "@earendil-works/elanor-react";
import { uuidv7 } from "@earendil-works/p4/v1";
import { thingMentionType } from "@earendil-works/p4/v1/mentions";
import {
	type Access,
	ChatBubbleIcon,
	ErrorLine,
	Popover,
	useAction,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { type EntryRendererProps, MessageMention } from "@earendil-works/p4/v1/web/transcript";
import { useMemo, useState } from "react";
import styles from "./board.module.css";
import { BoardKind, type CanvasSendData, NOTE_MAX, type Rect } from "./contract.ts";
import { messages } from "./messages.ts";

/** A board's Read: its `send`. */
type Read = Access<typeof BoardKind.contract, "read">;

/** The bar's Send: a note in a popover under it, sent with the region the view shows. */
export function SendToAgent({ read, region }: { readonly read: Read; readonly region: () => Rect }) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const [note, setNote] = useState("");
	const action = useAction(read);
	const send = () => {
		const text = note.trim();
		void action
			.run((ctx) =>
				read.send(
					{
						selection: { kind: "region", region: region() },
						...(text === "" ? {} : { note: text }),
						requestId: uuidv7(),
					},
					ctx,
				),
			)
			.then((result) => {
				if (result.kind !== "done") return;
				// The note sent; one written meanwhile (a slow answer) stays.
				setNote((now) => (now.trim() === text ? "" : now));
				popup.onOpenChange(false);
			});
	};
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				render={
					<IconButton
						aria-label={t("sendToAgent")}
						data-canvas-send=""
						density="compact"
						hierarchy="tertiary"
						title={t("sendToAgent")}
					/>
				}
			>
				<ChatBubbleIcon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" sideOffset={4}>
					<Popover.Popup aria-label={t("sendToAgent")} className={styles.sendPopup} data-canvas-send-form="">
						<TextArea
							aria-label={t("noteLabel")}
							autoFocus
							data-canvas-send-note=""
							maxLength={NOTE_MAX}
							onValueChange={(value: string) => setNote(value)}
							placeholder={t("noteHint")}
							value={note}
						/>
						{action.error === undefined ? null : <ErrorLine text={action.error} />}
						<div className={styles.sendActions}>
							<Button data-canvas-send-go="" density="compact" onClick={send} pending={action.pending}>
								{t("send")}
							</Button>
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The board kind's mention type: a board's chip. */
const BOARD_MENTION = thingMentionType(BoardKind).name;

/** A person's board sent to the agent, in the transcript (see the file's head). */
export function CanvasSendBody({ entry, session }: EntryRendererProps<CanvasSendData>) {
	const { t } = useMessages(messages);
	const { board, name, selection, note } = entry.data;
	const subject = useMemo(() => ({ workspace: session, thing: board }), [session, board]);
	return (
		<div className={styles.sent} data-canvas-sent={board}>
			<div className={styles.sentFrom}>
				<MessageMention label={name} subject={subject} type={BOARD_MENTION} />
				<span className={styles.sentWhat}>
					{selection.kind === "region" ? t("sentRegion") : t("sentItems", selection.items.length)}
				</span>
			</div>
			{note === null ? null : <span>{note}</span>}
		</div>
	);
}
