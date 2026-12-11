// The one header row of the coding app's main area (target §20; the crumb mock's A), every screen's: `TitleRow` with,
// on a phone, the rail's ☰ first; then what the main area shows named (its mark or icon and its name, "· Settings"
// muted after it while its Settings show) with an optional line beside it (under it on a phone: a session's machine and
// folder); then the screen's own buttons (a session's header items and side toggles); then ⚙ (the main area's Settings,
// `SettingsRoute`); last, on a phone and while the desktop's sidebar is collapsed, the chrome's `ChromeMenu`: the app's
// one bar (else the rail's head has it, `useStatusesInMain`). The title is no control: no way up, no menu (the rail is
// the map; rename is the row's ⋯ and Settings; a Settings face carries its own one step up).

import { TitleRow, useMessages } from "@earendil-works/p4/v1/web";
import { ChromeMenu } from "@earendil-works/p4/v1/web/chrome";
import { type ReactNode, useContext } from "react";
import { RailButton, useStatusesInMain } from "./app-frame.tsx";
import { messages } from "./messages.ts";
import { SettingsRoute } from "./settings-route.tsx";

/**
 * A main-area header: `mark` before the `name` (drawn as `title` where given: a thing's name renamed in place while its
 * Settings show), `line` beside it (under it on a phone), `actions` before the gear; `gear` "toggle" (its Settings open
 * and close), "only" (Settings is all it has: shown pressed, inert) or "none"; `data` its test hooks.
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
	const settings = useContext(SettingsRoute);
	const statuses = useStatusesInMain();
	const on = gear === "only" || settings.shown;
	return (
		<TitleRow
			actions={actions}
			data={data}
			end={statuses ? <ChromeMenu /> : undefined}
			gear={
				gear === "none"
					? undefined
					: {
							label: name === undefined ? t("settings") : t("settingsOf", name),
							shown: settings.shown,
							only: gear === "only",
							onToggle: settings.shown ? settings.close : () => settings.open(),
							data: { "data-coding-settings-gear": on ? "on" : "off" },
						}
			}
			lead={<RailButton />}
			level={2}
			line={line}
			mark={mark}
			name={name ?? ""}
			title={title}
		/>
	);
}
