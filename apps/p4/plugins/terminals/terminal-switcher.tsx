// A phone's switcher, at the top of the Terminals pane (no room for the desktop's list): Elanor's switcher (as the app
// switcher's), the shown terminal's icon and name (`terminal-mark.tsx`) in the text's colour, as the trigger of a menu
// listing every terminal of the session (each with its icon, its marker while it has news, where it runs or how it
// ended, the agent's marked, the shown one checked), then Kill (Remove once ended) of the shown one, then the places a
// new terminal opens at (`NewItems`). The marker on the trigger says another terminal has news. `Switcher` reads the
// titles and the markers of the screens (`pane-screens.ts`), rendering at each screen update; the switcher itself
// (`SwitcherView`) is a memo component, drawn only when a name or a marker changed.

import { Menu, ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	CloseIcon,
	KeyboardArrowDownIcon,
	SmartToyIcon,
	useMessages,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { memo } from "react";
import { useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import { NewItems } from "./new-terminal.tsx";
import type { TerminalRow } from "./own.ts";
import styles from "./pane.module.css";
import type { PaneControls } from "./pane-controls.ts";
import { useTitles, useUnseen } from "./pane-screens.ts";
import type { ListAnswers, TerminalListProps } from "./terminal-list.tsx";
import { TerminalMarkIcon, UnseenMarker, useTerminalNames } from "./terminal-mark.tsx";

/** The switcher (see the file's head): its answers read from the screens, drawn by the memo `SwitcherView`. */
export function Switcher(props: TerminalListProps) {
	const names = useTerminalNames(props.rows, useTitles());
	const unseen = useUnseen(props.rows, props.shown.terminal);
	return <SwitcherView {...props} names={names} unseen={unseen} />;
}

/** The switcher's trigger and menu (see the file's head). */
const SwitcherView = memo(function SwitcherView({
	controls,
	rows,
	shown,
	names,
	unseen,
}: TerminalListProps & ListAnswers) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	return (
		<ProjectSwitcher.Root {...popup}>
			<ProjectSwitcher.Trigger
				className={styles.switcher}
				data-terminals-switcher={shown.terminal}
				indicator={<KeyboardArrowDownIcon aria-hidden className={styles.chevron} />}
			>
				<span className={styles.shown}>
					<span className={styles.shownIcon}>
						<TerminalMarkIcon row={shown} />
					</span>
					<span className={styles.label}>{names.get(shown.terminal)}</span>
					{unseen.size === 0 ? null : <UnseenMarker label={t("unseenOthers")} />}
				</span>
			</ProjectSwitcher.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup className={styles.menu} data-terminals-menu="">
						<Menu.Group>
							<Menu.GroupLabel>{t("terminals")}</Menu.GroupLabel>
							{rows.map((row) => (
								<TerminalItem
									controls={controls}
									key={row.terminal}
									name={names.get(row.terminal)!}
									row={row}
									shown={row.terminal === shown.terminal}
									unseen={unseen.has(row.terminal)}
								/>
							))}
						</Menu.Group>
						<Menu.Item
							data-terminals-kill={shown.terminal}
							disabled={controls.pending}
							icon={<CloseIcon />}
							onClick={() => controls.kill(shown)}
						>
							{shown.run.kind === "ended" ? t("remove", shown.number) : t("kill", shown.number)}
						</Menu.Item>
						<Menu.Separator />
						<NewItems controls={controls} />
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</ProjectSwitcher.Root>
	);
});

/** One terminal of the menu: its icon, its name and the agent's mark, where it runs or how it ended, a check if shown. */
const TerminalItem = memo(function TerminalItem({
	controls,
	row,
	name,
	shown,
	unseen,
}: {
	readonly controls: PaneControls;
	readonly row: TerminalRow;
	readonly name: string;
	readonly shown: boolean;
	readonly unseen: boolean;
}) {
	const { t } = useMessages(messages);
	// An ended row shows how it ended, never where it ran: no words to make for it.
	const where = useLocationWords(
		controls.session,
		row.run.kind === "running" ? row.location : undefined,
		controls.machines,
	);
	const end =
		row.run.kind === "ended"
			? row.run.exitCode === null
				? t("endedShort")
				: t("exitedShort", row.run.exitCode)
			: unseen
				? t("unseen")
				: (where?.text ?? "");
	return (
		<Menu.Item
			aria-current={shown ? "true" : undefined}
			data-current={shown ? "" : undefined}
			data-terminals-ended={row.run.kind === "ended" ? "" : undefined}
			data-terminals-item={row.terminal}
			data-terminals-unseen={unseen ? "" : undefined}
			endAdornment={shown ? <CheckIcon /> : undefined}
			icon={<TerminalMarkIcon row={row} />}
			onClick={() => controls.show(row.terminal)}
		>
			<span className={styles.itemText}>
				<span className={styles.itemLabel}>{name}</span>
				{unseen ? <UnseenMarker label={t("unseen")} /> : null}
				{row.opener.kind === "agent" ? (
					<span aria-label={t("byAgent")} className={styles.agent} role="img">
						<SmartToyIcon />
					</span>
				) : null}
				<span className={styles.sub} title={row.run.kind === "running" ? where?.full : undefined}>
					{end}
				</span>
			</span>
		</Menu.Item>
	);
});
