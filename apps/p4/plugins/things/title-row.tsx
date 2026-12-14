// `TitleRow`, behind `/v1/web`'s token: the one title row of a screen (a placed session frame's header, the chrome's
// row over a page no app draws).
// The row stays one line, as tall as its buttons: on a desktop the `line` gives way before the title; the title block
// gives way first (truncated), every button keeps its size.

import { Heading, IconButton } from "@earendil-works/elanor-react";
import { SettingsIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { TitleRowProps } from "@earendil-works/p4/v1/web/kit";
import { page } from "./page-messages.ts";
import styles from "./title-row.module.css";

/** A screen's title row (see the file's head); `level` its heading's level (the page's own, 1; in an app, 2). */
export function TitleRow({ lead, mark, name, title, line, actions, gear, level, data }: TitleRowProps) {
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
		</div>
	);
}
