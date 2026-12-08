// The one header row of the coding app's main area (target §20; the crumb mock's A), every screen's: on a phone the
// rail's ☰ first; then the title block, what the main area shows named (its mark or icon and its name, "· Settings"
// muted after it while its Settings show) with an optional line under it (a session's machine and folder); then the
// screen's own buttons (a session's header items and side toggles); then ⚙ (`SettingsGear`); last, on a phone, the
// chrome's account (`ChromeMenu`): the app's one bar. The title gives way first (truncated), every button keeps its
// size. The title is no control: no way up, no menu (the rail is the map; rename is the row's ⋯ and Settings).

import { Heading } from "@earendil-works/elanor-react";
import { ChromeMenu, useMessages } from "@earendil-works/p4/v1/web";
import { type ReactNode, useContext } from "react";
import { RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SettingsGear, SettingsRoute } from "./settings-gear.tsx";

/**
 * A main-area header: `mark` before the `name` (drawn as `title` where given: a thing's name renamed in place while its
 * Settings show), `line` under it, `actions` before the gear; `gear` "toggle" (its Settings open and close), "only"
 * (Settings is all it has: shown pressed, inert) or "none"; `data` its test hooks.
 */
export function MainHeader({
	mark,
	name,
	title,
	line,
	actions,
	gear,
	data,
}: {
	readonly mark: ReactNode;
	readonly name: string | undefined;
	readonly title?: ReactNode;
	readonly line?: ReactNode;
	readonly actions?: ReactNode;
	readonly gear: "toggle" | "only" | "none";
	readonly data: Readonly<Record<`data-${string}`, string>>;
}) {
	const { t } = useMessages(messages);
	const settings = useContext(SettingsRoute).shown || gear === "only";
	return (
		<div className={styles.header} {...data}>
			<RailButton />
			<div className={styles.titleBlock}>
				<span className={styles.titleLine}>
					{mark}
					<Heading className={styles.title} level={2}>
						<span className={styles.titleName}>{title ?? name ?? ""}</span>
						{settings && gear !== "none" ? (
							<span className={styles.titleFace}>{` · ${t("settings")}`}</span>
						) : null}
					</Heading>
				</span>
				{line}
			</div>
			{actions}
			{gear === "none" ? null : <SettingsGear name={name} only={gear === "only"} />}
			<ChromeMenu />
		</div>
	);
}
