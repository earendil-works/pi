// The session frame's header: on a phone the rail's ☰ first; the session's name and its status mark (from its row facts
// in `info`; on a phone the chrome's menu, `ChromeMenu`, with ▾: the app's one bar), the gear (the session's settings sheet, in the app), the header items of `SessionParts` in plugin order,
// then a toggle per side entry (its icon, named by its title, pressed while its tab shows): a press opens the side pane
// on that tab, or closes the pane when the tab shows; last, on a phone, the chrome's menu icon. No model chip: the composer's pickers are the one place to see
// and set the model.

import { Heading, IconButton } from "@earendil-works/elanor-react";
import type { SessionId, Workspace } from "@earendil-works/p4/v1";
import { ChromeMenu, SessionMark, type ThingHold, useMessageText, useWatch } from "@earendil-works/p4/v1/web";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import type { HeaderPart, SidePart } from "./session-parts.ts";
import { SettingsGear } from "./settings-gear.tsx";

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
		<div className={styles.header} data-coding-session-header="">
			<RailButton />
			<ChromeMenu>
				<span className={styles.titleLine}>
					{info?.present === true ? (
						<SessionMark row={{ attention: info.attention, summary: info.summary, marks: NO_MARKS }} />
					) : null}
					<Heading className={styles.title} level={2}>
						{info?.name ?? ""}
					</Heading>
				</span>
			</ChromeMenu>
			<span className={styles.fill} />
			<SettingsGear name={info?.name} />
			{items.map(({ part, component: Item }) => (
				<span data-coding-header-item={part} key={part}>
					<Item session={session} />
				</span>
			))}
			{side.map(({ part, title, Icon }) => (
				<IconButton
					aria-label={text(title)}
					aria-pressed={shown === part}
					data-coding-side-toggle={part}
					hierarchy="tertiary"
					key={part}
					onClick={() => onToggle(part)}
				>
					<Icon />
				</IconButton>
			))}
			<ChromeMenu />
		</div>
	);
}
