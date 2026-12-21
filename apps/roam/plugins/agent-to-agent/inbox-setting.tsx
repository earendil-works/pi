// A session's inbox on the page: the last part of the agent to agent thing's Settings (`switchesPage`'s `more`), shown
// where the thing's face is opened at a session (its Settings lists the thing in effect coming down to it): who may
// message the session, with its default named (open, or only replies while Private). A pick sets it at once for a
// holder of Edit (people at Editor of the session); read only for anyone else present there. Nothing at a place. A
// refusal or a failure of what it reads is said where the row would be.

import { type SessionId, sessionOf } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ErrorLine,
	PickRow,
	RowList,
	type ThingSettingsProps,
	useAction,
	useHeld,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import type { Inbox } from "./contract.ts";
import { HoldState } from "./hold-state.tsx";
import { messages } from "./messages.ts";
import { SessionInbox } from "./own.ts";

/** What the part reads of the place it is shown at. */
const INFO = ["info"] as const;

/** What it reads of the inbox. */
const INBOX = ["inbox"] as const;

/** The inbox's row where the thing's face is a session's (see the file's head). */
export function InboxSetting({ workspace }: ThingSettingsProps) {
	const place = useWorkspace(workspace, INFO);
	if (place.kind !== "ready") return <HoldState hold={place} />;
	return place.held.data.info.kind === SessionWorkspace.name ? (
		<SessionInboxRow session={sessionOf(workspace)} />
	) : null;
}

/** Session `session`'s inbox row. */
function SessionInboxRow({ session }: { readonly session: SessionId }) {
	const { t } = useMessages(messages);
	const hold = useHeld(SessionInbox, { session }, INBOX);
	const edit = hold.kind === "ready" ? hold.held.can.edit : undefined;
	const action = useAction(edit);
	if (hold.kind !== "ready") return <HoldState hold={hold} />;
	const { inbox, set, private: closed } = hold.held.data.inbox;
	const options = [
		{ value: "open", label: t("inboxOpen") },
		{ value: "replies", label: t("inboxReplies") },
	] as const;
	return (
		<>
			<RowList data={{ "data-a2a-inbox": inbox }}>
				<PickRow<Inbox>
					data={{ "data-a2a-inbox-pick": "" }}
					description={set ? undefined : t(closed ? "inboxDefaultPrivate" : "inboxDefault")}
					label={t("inbox")}
					onPick={
						edit === undefined
							? undefined
							: (picked) => void action.overlap((ctx) => edit.setInbox({ inbox: picked }, ctx))
					}
					options={options}
					value={inbox}
				/>
			</RowList>
			<ErrorLine text={action.error} />
		</>
	);
}
