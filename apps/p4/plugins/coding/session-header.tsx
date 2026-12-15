// The session frame's header (`MainHeader`; target §20, "The session frame").
// The status mark has a slot of its own (empty until its facts are in), so the name never moves; its row facts are held
// by the mark alone, so a turn renders the mark, not the header, its actions or the frame. No model chip: the
// composer's pickers are the one place to see and set the model. No ⚙: a session's Settings are its rail row's ⋯. No
// side entries: the area's "+" menus open them (`add-view.tsx`).

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ChatBubbleIcon, useWorkspace } from "@earendil-works/p4/v1/web";
import { markOf, type RowStatus, reasonOf, SessionLocation, SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { SubagentTitle } from "@earendil-works/p4/v1/web/subagents";
import { type ReactNode, useMemo } from "react";
import styles from "./coding.module.css";
import { HeaderItem, MainHeader } from "./main-header.tsx";
import { SessionHere } from "./session-here.tsx";
import type { HeaderPart } from "./session-parts.ts";

/** No marks: the frame shows the session, so its header never says unread. */
const NO_MARKS = {};

/** What the header reads of the session's workspace: its name (the mark reads the row facts itself). */
const INFO = ["info"] as const;

/**
 * The header of session `session` bound to `conversation` (`undefined` until the main one is known; a `subagent`'s: its
 * breadcrumb), with the registry's header `items`.
 */
export function SessionHeader({
	session,
	conversation,
	subagent,
	items,
	things,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly subagent: boolean;
	readonly items: readonly HeaderPart[];
	/** Things · N, the header's on a desktop (on a phone it ends the area's strip); none: not here. */
	readonly things: ReactNode;
}) {
	const held = useWorkspace(session, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	// One element while what it shows stays: a rename renders the title, the actions not.
	const actions = useMemo(
		() => (
			<>
				<HeaderItem>
					<SessionHere session={session} />
				</HeaderItem>
				{things === undefined ? null : <HeaderItem>{things}</HeaderItem>}
				{conversation === undefined
					? null
					: items.map(({ part, component: Item }) => (
							<HeaderItem key={part}>
								<span data-coding-header-item={part}>
									<Item conversation={conversation} session={session} />
								</span>
							</HeaderItem>
						))}
			</>
		),
		[session, things, conversation, items],
	);
	return (
		<MainHeader
			actions={actions}
			data={{ "data-coding-session-header": "" }}
			line={<SessionLocation conversation={subagent ? conversation : undefined} session={session} />}
			mark={subagent ? null : <HeaderMark session={session} />}
			name={info?.name}
			title={
				subagent && conversation !== undefined ? (
					<SubagentTitle conversation={conversation} session={session} />
				) : undefined
			}
		/>
	);
}

/** What the mark reads of the session's workspace: its row facts alone. */
const ACTIVITY = ["activity"] as const;

/**
 * Session `session`'s status mark in the header's slot, from its row facts: the mark while it has one, else the
 * session's own icon. Until the facts are in, the slot stays empty (it keeps its size, so the name never moves): no
 * status is shown that wasn't read.
 */
function HeaderMark({ session }: { readonly session: SessionId }) {
	const hold = useWorkspace(session, ACTIVITY);
	if (hold.kind !== "ready") return <span className={styles.titleMark} />;
	const { attention, summary } = hold.held.data.activity;
	const mark: RowStatus = { attention, summary, marks: NO_MARKS };
	const shown = markOf(mark);
	return (
		<span className={styles.titleMark} data-coding-title-mark={shown}>
			{shown === "idle" ? <ChatBubbleIcon /> : <SessionMark reason={reasonOf(mark)} status={shown} />}
		</span>
	);
}
