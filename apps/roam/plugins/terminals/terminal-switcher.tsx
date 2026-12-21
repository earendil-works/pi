// A phone's terminal switcher, at the top of the Terminals pane (no room for the desktop's list).
// `Switcher` renders at each screen update; the switcher itself (`SwitcherView`) is a memo component, drawn only when a
// name or a marker changed.

import { Menu, ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	CheckIcon,
	CloseIcon,
	KeyboardArrowDownIcon,
	SmartToyIcon,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import { memo } from "react";
import { useLocationWords } from "./location-words.ts";
import { messages } from "./messages.ts";
import { NewItems, offersNew } from "./new-terminal.tsx";
import type { TerminalRow } from "./own.ts";
import styles from "./pane.module.css";
import { accessTo, type PaneControls } from "./pane-controls.ts";
import { useTitles, useUnseen } from "./pane-screens.ts";
import type { ListAnswers, TerminalListProps } from "./terminal-list.tsx";
import { TerminalMarkIcon, UnseenMarker, useTerminalNames } from "./terminal-mark.tsx";

/** What the switcher shows: the list's, with a terminal shown (a pane with none shows no switcher). */
type SwitcherProps = TerminalListProps & { readonly shown: TerminalRow };

/** The switcher (see the file's head): its answers read from the screens, drawn by the memo `SwitcherView`. */
export function Switcher(props: SwitcherProps) {
	const names = useTerminalNames(props.rows, useTitles());
	const unseen = useUnseen(props.rows, props.shown.terminal);
	return <SwitcherView {...props} names={names} unseen={unseen} />;
}

/** The switcher's trigger and menu (see the file's head). */
const SwitcherView = memo(function SwitcherView({ controls, rows, shown, names, unseen }: SwitcherProps & ListAnswers) {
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
						{accessTo(controls, shown.location.machine) === "use" ? (
							<Menu.Item
								data-terminals-kill={shown.terminal}
								disabled={controls.pending}
								icon={<CloseIcon />}
								onClick={() => controls.kill(shown)}
							>
								{shown.run.kind === "ended" ? t("remove", shown.number) : t("kill", shown.number)}
							</Menu.Item>
						) : null}
						{offersNew(controls) ? (
							<>
								<Menu.Separator />
								<NewItems controls={controls} />
							</>
						) : null}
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
