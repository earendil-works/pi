// The session frame's header (`MainHeader`): the session's name after its status mark in a slot of its own, as the
// rail's rows have it (the icon column and its gap; an idle session its own icon, so the name never moves), from its
// row facts in `info`; under it where it runs (`SessionLocation`: its machine and folder); then Things · N (the things
// living in the session: `session-things.tsx`); then the plugins' hook points
// (target §20, "The session frame"): the header items of `SessionParts` in plugin order, then a toggle per side entry
// (its plugin's icon, named by its title, its tooltip, pressed while its tab shows): a press opens the side pane on that
// tab, or closes the pane when the tab shows; then the gear (the session's settings sheet, in the app). No model chip:
// the composer's pickers are the one place to see and set the model.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId, Workspace } from "@earendil-works/p4/v1";
import {
	ChatBubbleIcon,
	markOf,
	type RowStatus,
	SessionLocation,
	SessionMark,
	type ThingHold,
	useMessageText,
	useWatch,
} from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { MainHeader } from "./main-header.tsx";
import type { HeaderPart, SidePart } from "./session-parts.ts";
import { SessionThings } from "./session-things.tsx";

/** No marks: the frame shows the session, so its header never says unread. */
const NO_MARKS = {};

/**
 * The header of session `session` (held as `workspace`), with the registry's header `items` and a toggle per side
 * entry (`side`; `shown` the part the pane shows).
 */
export function SessionHeader({
	session,
	workspace,
	items,
	side,
	shown,
	onToggle,
}: {
	readonly session: SessionId;
	readonly workspace: ThingHold<typeof Workspace>;
	readonly items: readonly HeaderPart[];
	readonly side: readonly SidePart[];
	readonly shown: string | undefined;
	readonly onToggle: (part: string) => void;
}) {
	const info = useWatch(workspace.kind === "ready" ? workspace.ref.info : undefined);
	const text = useMessageText();
	return (
		<MainHeader
			actions={
				<>
					<SessionThings session={session} />
					{items.map(({ part, component: Item }) => (
						<span data-coding-header-item={part} key={part}>
							<Item session={session} />
						</span>
					))}
					{side.map(({ part, title, Icon }) => (
						<Tooltip.Root key={part}>
							<Tooltip.Trigger
								render={
									<IconButton
										aria-label={text(title)}
										aria-pressed={shown === part}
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
			line={<SessionLocation session={session} />}
			mark={
				info?.present === true ? <HeaderMark row={{ attention: info.attention, summary: info.summary }} /> : null
			}
			name={info?.name}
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
