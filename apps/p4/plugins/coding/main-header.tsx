// An ordinary screen's title and actions, in the window's title bar or a placed session frame's own row.
// Settings has a separate title with a path and a close action (settings-header.tsx).

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { SettingsIcon, TitleRow, useMessages, useNarrowViewport } from "@earendil-works/p4/v1/web";
import { ChromeMenu, TitleBarItem, TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import { createContext, type ReactNode, useContext } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { OpenSettings } from "./settings-route.tsx";

/** Where a screen's header draws: in the window's title bar (the coding app's own screens), or in the frame itself. */
export const HeaderPlace = createContext<"title-bar" | "frame">("title-bar");

type HeaderProps = {
	readonly mark: ReactNode;
	readonly name: string | undefined;
	readonly title?: ReactNode;
	readonly line?: ReactNode;
	readonly actions?: ReactNode;
	readonly settingsFor?: string;
	readonly data: Readonly<Record<`data-${string}`, string>>;
};

/** A screen's name, optional subtitle and actions, with settings named for the kind they apply to. */
export function MainHeader({ mark, name, title, line, actions, settingsFor, data }: HeaderProps) {
	const buttons = (
		<>
			{actions}
			{settingsFor === undefined ? null : <SettingsButton scope={settingsFor} />}
		</>
	);
	if (useContext(HeaderPlace) === "frame")
		return (
			<div className={styles.frameHead}>
				<TitleRow actions={buttons} data={data} level={2} line={line} mark={mark} name={name ?? ""} title={title} />
			</div>
		);
	return (
		<>
			<TitleBarTitle icon={mark} subtitle={line} title={<span className={styles.titleName}>{title ?? name}</span>} />
			<BarActions data={data}>{buttons}</BarActions>
		</>
	);
}

/** The screen's buttons, followed on a phone by the chrome's statuses. */
export function BarActions({ data, children }: { readonly data?: HeaderProps["data"]; readonly children: ReactNode }) {
	const narrow = useNarrowViewport();
	return (
		<TitleBarItem slot="trailing">
			<span className={styles.barItems} {...data}>
				{children}
				{narrow ? <ChromeMenu /> : null}
			</span>
		</TitleBarItem>
	);
}

function SettingsButton({ scope }: { readonly scope: string }) {
	const { t } = useMessages(messages);
	const open = useContext(OpenSettings);
	const label = t("settingsOf", scope);
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={label}
						className={styles.gear}
						data-coding-settings-gear="off"
						hierarchy="tertiary"
						onClick={open}
					/>
				}
			>
				<SettingsIcon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner>
					<Tooltip.Popup>{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
