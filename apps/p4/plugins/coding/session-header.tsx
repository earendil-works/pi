// The header of a session frame another app places (`SessionFrame`; target §20, "The session frame"): a title row of
// the frame's own (`TitleRow`), since the window's title bar names no screen. The status mark has a slot of its own
// (empty until its facts are in), so the name never moves; its row facts are held by the mark alone, so a turn renders
// the mark, not the header, its actions or the frame. No model chip and no location line: the composer's footer is the
// one place to see and set the model and where the session works (its computer icon). No ⚙: a session's Settings are
// its rail row's ⋯. No side entries: the area's "+" menus open them (`add-view.tsx`).

import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ChatBubbleIcon, TitleRow, useWorkspace } from "@earendil-works/p4/v1/web";
import { markOf, type RowStatus, reasonOf } from "@earendil-works/p4/v1/web/sessions";
import { SubagentTitle } from "@earendil-works/p4/v1/web/subagents";
import { type ReactNode, useMemo } from "react";
import styles from "./coding.module.css";
import { SessionHere } from "./session-here.tsx";
import type { HeaderPart } from "./session-parts.ts";
import { SessionStatusMark } from "./session-status.tsx";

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
				<SessionHere session={session} />
				{things}
				{conversation === undefined
					? null
					: items.map(({ part, component: Item }) => (
							<span data-coding-header-item={part} key={part}>
								<Item conversation={conversation} session={session} />
							</span>
						))}
			</>
		),
		[session, things, conversation, items],
	);
	return (
		<div className={styles.frameHead}>
			<TitleRow
				actions={actions}
				data={{ "data-coding-session-header": "" }}
				level={2}
				mark={subagent ? null : <HeaderMark session={session} />}
				name={info?.name ?? ""}
				title={
					subagent && conversation !== undefined ? (
						<SubagentTitle conversation={conversation} session={session} />
					) : undefined
				}
			/>
		</div>
	);
}

/** What the mark reads of the session's workspace: its row facts alone. */
const ACTIVITY = ["activity"] as const;

/**
 * Session `session`'s status mark in the header's slot (also the coding app's title in the title bar, `SessionTitle`),
 * from its row facts: the mark while it has one (the rail row's, `SessionStatusMark`), else the session's own icon.
 * Until the facts are in, the slot stays empty (it keeps its size, so the name never moves): no status is shown that
 * wasn't read.
 */
export function HeaderMark({ session }: { readonly session: SessionId }) {
	const hold = useWorkspace(session, ACTIVITY);
	if (hold.kind !== "ready") return <span className={styles.titleMark} />;
	const { attention, summary } = hold.held.data.activity;
	const mark: RowStatus = { attention, summary, marks: NO_MARKS };
	const shown = markOf(mark);
	return (
		<span className={styles.titleMark} data-coding-title-mark={shown}>
			{shown === "idle" ? <ChatBubbleIcon /> : <SessionStatusMark reason={reasonOf(mark)} status={shown} />}
		</span>
	);
}
