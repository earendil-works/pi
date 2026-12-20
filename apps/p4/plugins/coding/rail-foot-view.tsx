// The coding app's default `RailFootView` (target §20, "The rail"): the Pi mark (a link home), the things switch and
// Settings, over the model the frame gathers (`rail-foot.tsx`). In the compact rail, Settings sits above the mark; the
// sidebar's toggle is the title bar's (`app-frame.tsx`). A plugin can replace this view
// (`componentOf(RailFootView, MyFoot, { replaces: true })`).

import { Stack, Tooltip } from "@earendil-works/elanor-react";
import { homePath, LayersIcon, PiMark, SettingsIcon, useLinkHref, useMessages } from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import rail from "./rail.module.css";
import type { RailFootModel } from "./rail-foot.tsx";
import { RailIconButton } from "./rail-icon-button.tsx";

/** The foot over `model` (see the file's head). */
export function RailFootViewImpl({ model }: { readonly model: RailFootModel }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const { frame, settings, things } = model;
	const compact = frame.kind === "sidebar" && frame.collapsed;
	const gear =
		settings === undefined ? null : (
			<RailIconButton
				aria-pressed={settings.pressed}
				data-coding-pi-settings={settings.pressed ? "on" : "off"}
				label={t("settings")}
				onClick={settings.toggle}
				side={compact ? "inline-end" : "top"}
			>
				<SettingsIcon />
			</RailIconButton>
		);
	// A link home; in the compact rail it goes last, at the bottom, so the tab order follows what people see.
	const mark = (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					// biome-ignore lint/a11y/useAnchorContent: the trigger renders the mark inside it; the label names it.
					<a aria-label={t("home")} className={styles.footMark} data-coding-pi-mark="" href={href(homePath([]))} />
				}
			>
				<PiMark size={20} />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side={compact ? "inline-end" : "top"}>
					<Tooltip.Popup data-coding-tip="">{t("home")}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
	return (
		<Stack
			align="center"
			className={`${rail.controls} ${styles.railFoot}`}
			data-coding-rail-foot=""
			direction={compact ? "column" : "row"}
			gap="small"
		>
			{compact ? null : mark}
			{compact ? gear : null}
			{compact ? mark : null}
			{compact ? null : (
				<RailIconButton
					aria-pressed={things.on}
					data-coding-things-switch={things.on ? "on" : "off"}
					label={t(things.on ? "hideThings" : "showThings")}
					onClick={() => things.set(!things.on)}
					side="top"
				>
					<LayersIcon />
				</RailIconButton>
			)}
			{compact ? null : gear}
		</Stack>
	);
}
