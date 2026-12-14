// `TitleRow`, behind `/v1/web`'s token: the one title row of a screen (a placed session frame's header, the chrome's
// row over a page no app draws): `lead` first, then the title block, what the screen shows named (`mark`
// before it, the name or `title` in its place: a name renamed in place, and "· Settings" muted after it while its
// Settings show), with an optional `line` beside it on a desktop (giving way before the title, so the row stays one
// line, as tall as its buttons) and under it on a phone; then `actions` (a screen's own buttons), the gear, and `end`.
// The title block gives way first (truncated), every button keeps its size. The gear opens and closes the shown thing's
// Settings, shown pressed while they show; one whose screen is Settings alone is pressed and inert. The title is no
// control.

import { Heading, IconButton } from "@earendil-works/elanor-react";
import { SettingsIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { TitleRowProps } from "@earendil-works/p4/v1/web/kit";
import { page } from "./page-messages.ts";
import styles from "./title-row.module.css";

/** A screen's title row (see the file's head); `level` its heading's level (the page's own, 1; in an app, 2). */
export function TitleRow({ lead, mark, name, title, line, actions, gear, end, level, data }: TitleRowProps) {
	const { t } = useMessages(page);
	const settings = gear !== undefined && (gear.shown || gear.only);
	return (
		<div className={styles.row} {...data}>
			{lead}
			<div className={styles.block}>
				<span className={styles.line}>
					{mark}
					<Heading className={styles.title} level={level} size={6}>
						<span className={styles.name}>{title ?? name}</span>
						{settings ? <span className={styles.face}>{` · ${t("settings")}`}</span> : null}
					</Heading>
				</span>
				{line === undefined ? null : <span className={styles.aside}>{line}</span>}
			</div>
			{actions}
			{gear === undefined ? null : (
				<IconButton
					aria-disabled={gear.only ? true : undefined}
					aria-label={gear.label}
					aria-pressed={settings}
					className={styles.gear}
					hierarchy="tertiary"
					onClick={gear.only ? undefined : gear.onToggle}
					{...gear.data}
				>
					<SettingsIcon />
				</IconButton>
			)}
			{end}
		</div>
	);
}
