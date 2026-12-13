// The one header of the coding app's main area (target §20; the crumb mock's A), every screen's: what the main area
// shows named (its mark or icon and its name, "· Settings" muted after it while its Settings show) with an optional
// line (a session's machine and folder); then the screen's own buttons (a session's header items and side toggles), ⚙
// (the main area's Settings, `SettingsRoute`) and, on a phone, the chrome's `ChromeMenu` (on a desktop it is above the
// sidebar, `app-frame.tsx`). The coding app's own screens put it in the window's title bar (`TitleBarTitle`,
// `TitleBarItem`); a session's frame another app places (`SessionFrame`) draws it as a `TitleRow` at its top
// (`HeaderPlace`): another app's pane is no window, and several frames may share a page. The title is no control: no
// way up, no menu (the rail is the map; rename is the row's ⋯ and Settings; a Settings face carries its own one step
// up).

import { IconButton } from "@earendil-works/elanor-react";
import { SettingsIcon, type TitleGear, TitleRow, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { ChromeMenu, TitleBarItem, TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import { createContext, type ReactNode, useContext } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { SettingsRoute } from "./settings-route.tsx";

/** Where a screen's header draws: in the window's title bar (the coding app's own screens), or in the frame itself. */
export const HeaderPlace = createContext<"title-bar" | "frame">("title-bar");

/** What a main-area header takes (see `MainHeader`). */
type HeaderProps = {
	readonly mark: ReactNode;
	readonly name: string | undefined;
	readonly title?: ReactNode;
	readonly line?: ReactNode;
	readonly actions?: ReactNode;
	readonly gear: "toggle" | "only" | "none";
	readonly data: Readonly<Record<`data-${string}`, string>>;
};

/**
 * A main-area header: `mark` before the `name` (drawn as `title` where given: a thing's name renamed in place while its
 * Settings show), `line` beside it (under it on a phone), `actions` before the gear; `gear` "toggle" (its Settings open
 * and close), "only" (Settings is all it has: shown pressed, inert) or "none"; `data` its test hooks.
 */
export function MainHeader(props: HeaderProps) {
	return useContext(HeaderPlace) === "frame" ? <FrameHeader {...props} /> : <BarHeader {...props} />;
}

/** The header in the window's title bar: its title, and its buttons, ⚙ and (on a phone) the statuses at the end. */
function BarHeader({ mark, name, title, line, actions, gear, data }: HeaderProps) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const settingsGear = useTitleGear(name, gear);
	const on = settingsGear !== undefined && (settingsGear.shown || settingsGear.only);
	return (
		<>
			<TitleBarTitle
				icon={mark}
				subtitle={line}
				title={
					<>
						<span className={styles.titleName}>{title ?? name}</span>
						{on ? <span className={styles.titleFace}>{` · ${t("settings")}`}</span> : null}
					</>
				}
			/>
			<TitleBarItem slot="trailing">
				<span className={styles.barItems} {...data}>
					{actions}
					{settingsGear === undefined ? null : (
						<IconButton
							aria-disabled={settingsGear.only ? true : undefined}
							aria-label={settingsGear.label}
							aria-pressed={on}
							className={styles.gear}
							hierarchy="tertiary"
							onClick={settingsGear.only ? undefined : settingsGear.onToggle}
							{...settingsGear.data}
						>
							<SettingsIcon />
						</IconButton>
					)}
					{narrow ? <ChromeMenu /> : null}
				</span>
			</TitleBarItem>
		</>
	);
}

/** The header at the top of a frame another app places: one `TitleRow` in the band of the frame's tabs. */
function FrameHeader({ mark, name, title, line, actions, gear, data }: HeaderProps) {
	const settingsGear = useTitleGear(name, gear);
	return (
		<div className={styles.frameHead}>
			<TitleRow
				actions={actions}
				data={data}
				gear={settingsGear}
				level={2}
				line={line}
				mark={mark}
				name={name ?? ""}
				title={title}
			/>
		</div>
	);
}

/** The ⚙ of a header naming `name`, from the main area's Settings (`SettingsRoute`); none for `gear` "none". */
function useTitleGear(name: string | undefined, gear: HeaderProps["gear"]): TitleGear | undefined {
	const { t } = useMessages(messages);
	const settings = useContext(SettingsRoute);
	if (gear === "none") return undefined;
	const on = gear === "only" || settings.shown;
	return {
		label: name === undefined ? t("settings") : t("settingsOf", name),
		shown: settings.shown,
		only: gear === "only",
		onToggle: settings.shown ? settings.close : () => settings.open(),
		data: { "data-coding-settings-gear": on ? "on" : "off" },
	};
}
