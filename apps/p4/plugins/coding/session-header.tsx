// The session frame's header (`MainHeader`): the session's name (from `info`, held here) after its status mark in a slot
// of its own, as the rail's rows have it (the icon column and its gap; an idle session its own icon, an empty slot until
// its facts are in, so the name never moves), from its row facts (`activity`, held by the mark alone: a turn renders
// the mark, not the header, its actions or the frame); bound to a subagent, its breadcrumb instead ("‹ session ›
// subagent", `SubagentTitle`: ‹ back to the main conversation); beside it where the conversation runs (under it on a
// phone) (`SessionLocation`: its machine and folder); then who else is here (`session-here.tsx`: their initials, the
// Share sheet with Here now); then Things · N on a desktop (the things living in the session: `session-things.tsx`; on
// a phone the area's strip ends with it); then the plugins' hook points (target §20, "The session frame"): the header
// items of `SessionParts` in plugin order, each given the conversation the view is bound to (none until the main one is
// known), then a toggle per side entry opened by one (`opens`: its plugin's icon, named by its title, its tooltip,
// pressed while the entry is open in the session's area): a press opens it there with the focus, or closes it when
// open; then Session settings. No model chip: the composer's pickers are the one place to see and set the model.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ChatBubbleIcon, useMessages, useMessageText, useWorkspace } from "@earendil-works/p4/v1/web";
import { markOf, type RowStatus, reasonOf, SessionLocation, SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { SubagentTitle } from "@earendil-works/p4/v1/web/subagents";
import { type ReactNode, useMemo } from "react";
import styles from "./coding.module.css";
import { MainHeader } from "./main-header.tsx";
import { messages } from "./messages.ts";
import { SessionHere } from "./session-here.tsx";
import type { HeaderPart, SidePart } from "./session-parts.ts";

/** No marks: the frame shows the session, so its header never says unread. */
const NO_MARKS = {};

/** What the header reads of the session's workspace: its name (the mark reads the row facts itself). */
const INFO = ["info"] as const;

/**
 * The header of session `session` bound to `conversation` (`undefined` until the main one is known; a `subagent`'s: its
 * breadcrumb), with the registry's header `items` and a toggle per side entry a toggle opens (`side`; `open` the parts
 * open in the area).
 */
export function SessionHeader({
	session,
	conversation,
	subagent,
	items,
	side,
	open,
	onToggle,
	things,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly subagent: boolean;
	readonly items: readonly HeaderPart[];
	readonly side: readonly SidePart[];
	readonly open: ReadonlySet<string>;
	readonly onToggle: (part: string) => void;
	/** Things · N, the header's on a desktop (on a phone it ends the area's strip); none: not here. */
	readonly things: ReactNode;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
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
				{side.map(({ part, title, icon: Icon }) => (
					<Tooltip.Root key={part}>
						<Tooltip.Trigger
							render={
								<IconButton
									aria-label={text(title)}
									aria-pressed={open.has(part)}
									className={styles.gear}
									data-coding-side-toggle={part}
									hierarchy="tertiary"
									onClick={() => onToggle(part)}
								/>
							}
						>
							<Icon />
						</Tooltip.Trigger>
						<Tooltip.Portal>
							<Tooltip.Positioner>
								<Tooltip.Popup>{text(title)}</Tooltip.Popup>
							</Tooltip.Positioner>
						</Tooltip.Portal>
					</Tooltip.Root>
				))}
			</>
		),
		[session, things, conversation, items, side, open, onToggle, text],
	);
	return (
		<MainHeader
			actions={actions}
			data={{ "data-coding-session-header": "" }}
			settingsFor={t("sessionName")}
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
