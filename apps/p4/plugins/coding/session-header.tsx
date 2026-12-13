// The session frame's header (`MainHeader`): the session's name (renamed in place while its Settings show,
// `WorkspaceTitle`) after its status mark in a slot of its own, as the rail's rows have it (the icon column and its
// gap; an idle session its own icon, so the name never moves), from its row facts in `info`; bound to a subagent, its
// breadcrumb instead ("‹ session › subagent", `SubagentTitle`: ‹ back to the main conversation); beside it where the
// conversation runs (under it on a phone) (`SessionLocation`: its machine and folder); then who else is here
// (`session-here.tsx`: their initials, the Share sheet with Here now); then Things · N on a desktop (the things living
// in the session: `session-things.tsx`; on a phone the area's strip ends with it); then the plugins' hook points
// (target §20, "The session frame"): the header items of `SessionParts` in plugin order, each given the conversation
// the view is bound to (none until the main one is known), then a toggle per side entry opened by one (`opens`: its
// plugin's icon, named by its title, its tooltip, pressed while the entry is open in the session's area): a press opens
// it there with the focus, or closes it when open; then the gear (the session's settings sheet, in the app). No model
// chip: the composer's pickers are the one place to see and set the model.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId, Workspace } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ChatBubbleIcon, useMessageText, type ValueOf, WorkspaceTitle } from "@earendil-works/p4/v1/web";
import { markOf, type RowStatus, SessionLocation, SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { SubagentTitle } from "@earendil-works/p4/v1/web/subagents";
import { type ReactNode, useContext } from "react";
import styles from "./coding.module.css";
import { MainHeader } from "./main-header.tsx";
import { SessionHere } from "./session-here.tsx";
import type { HeaderPart, SidePart } from "./session-parts.ts";
import { SettingsRoute } from "./settings-route.tsx";

/** The session's workspace info, as its frame reads it. */
export type SessionInfo = ValueOf<typeof Workspace, "info">;

/** No marks: the frame shows the session, so its header never says unread. */
const NO_MARKS = {};

/**
 * The header of session `session` (`info`: its workspace's, once held) bound to `conversation` (`undefined` until the main one is
 * known; a `subagent`'s: its breadcrumb), with the registry's header `items` and a toggle per side entry a toggle opens
 * (`side`; `open` the parts open in the area).
 */
export function SessionHeader({
	session,
	conversation,
	subagent,
	info,
	items,
	side,
	open,
	onToggle,
	things,
}: {
	readonly session: SessionId;
	readonly conversation: ConversationKey | undefined;
	readonly subagent: boolean;
	readonly info: SessionInfo | undefined;
	readonly items: readonly HeaderPart[];
	readonly side: readonly SidePart[];
	readonly open: ReadonlySet<string>;
	readonly onToggle: (part: string) => void;
	/** Things · N, the header's on a desktop (on a phone it ends the area's strip); none: not here. */
	readonly things: ReactNode;
}) {
	const settings = useContext(SettingsRoute).shown;
	const text = useMessageText();
	return (
		<MainHeader
			actions={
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
			}
			data={{ "data-coding-session-header": "" }}
			gear="toggle"
			line={<SessionLocation conversation={subagent ? conversation : undefined} session={session} />}
			mark={
				!subagent && info?.present === true ? (
					<HeaderMark row={{ attention: info.attention, summary: info.summary }} />
				) : null
			}
			name={info?.name}
			title={
				subagent && conversation !== undefined ? (
					<SubagentTitle conversation={conversation} session={session} />
				) : settings && info !== undefined ? (
					<WorkspaceTitle workspace={info.workspace} />
				) : undefined
			}
		/>
	);
}

/** The session's status mark in the header's slot: the mark while it has one, else the session's own icon. */
function HeaderMark({ row }: { readonly row: Omit<RowStatus, "marks"> }) {
	const mark: RowStatus = { ...row, marks: NO_MARKS };
	return (
		<span className={styles.titleMark} data-coding-title-mark={markOf(mark)}>
			{markOf(mark) === "idle" ? <ChatBubbleIcon /> : <SessionMark row={mark} />}
		</span>
	);
}
