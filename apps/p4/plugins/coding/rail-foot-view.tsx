// The coding app's default `RailFootView` (target §20, "The rail"): the Pi mark (a link home), Collapse on
// desktop, Inbox, the things switch and Settings, over the model the frame gathers (`rail-foot.tsx`). In the compact
// rail, Inbox and Settings sit above Expand. A plugin can replace this view
// (`componentOf(RailFootView, MyFoot, { replaces: true })`).

import { Sidebar, Stack, Tooltip } from "@earendil-works/elanor-react";
import {
	DockToRightIcon,
	homePath,
	InboxIcon,
	LayersIcon,
	PiMark,
	SettingsIcon,
	useLinkHref,
	useMessages,
} from "@earendil-works/p4/v1/web";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import rail from "./rail.module.css";
import type { RailFootModel } from "./rail-foot.tsx";
import { RailIconButton } from "./rail-icon-button.tsx";

/** The foot over `model` (see the file's head). */
export function RailFootViewImpl({ model }: { readonly model: RailFootModel }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	const { frame, settings, inbox, things } = model;
	const compact = frame.kind === "sidebar" && frame.collapsed;
	const side = compact ? "inline-end" : "top";
	const inboxButton =
		inbox === undefined ? null : (
			<RailIconButton
				aria-current={inbox.pressed ? "page" : undefined}
				aria-pressed={inbox.pressed}
				data-coding-inbox-entry=""
				label={inbox.label}
				onClick={inbox.toggle}
				side={side}
				tip={inbox.tip}
			>
				<span className={styles.inboxGlyph}>
					<InboxIcon />
					{inbox.waiting ? (
						<span
							aria-hidden="true"
							className={`${styles.unseen} ${styles.inboxDot}`}
							data-coding-inbox-badge=""
						/>
					) : null}
				</span>
			</RailIconButton>
		);
	const gear =
		settings === undefined ? null : (
			<RailIconButton
				aria-pressed={settings.pressed}
				data-coding-pi-settings={settings.pressed ? "on" : "off"}
				label={t("settings")}
				onClick={settings.toggle}
				side={side}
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
				<Tooltip.Positioner side={side}>
					<Tooltip.Popup data-coding-tip="">{t("home")}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
	// The collapse control keeps its JSX slot in both states, so React keeps the element and its focus.
	return (
		<Stack
			align="center"
			className={`${rail.controls} ${styles.railFoot}`}
			data-coding-rail-foot=""
			direction={compact ? "column" : "row"}
			gap="small"
		>
			{compact ? null : mark}
			{compact ? inboxButton : null}
			{compact ? gear : null}
			{frame.kind === "sidebar" ? <Collapse collapsed={compact} /> : null}
			{compact ? mark : null}
			{compact ? null : inboxButton}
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

/** Keep the same trigger focused when the sidebar opens or closes. */
function Collapse({ collapsed }: { readonly collapsed: boolean }) {
	const { t } = useMessages(messages);
	return (
		<Sidebar.Trigger
			aria-expanded={!collapsed}
			aria-label={t(collapsed ? "expandRail" : "collapseRail")}
			// biome-ignore lint/a11y/useValidAriaValues: omit Elanor’s default toggle state; this disclosure announces aria-expanded instead.
			aria-pressed={undefined}
			className={styles.collapse}
			data-coding-rail-collapse=""
		>
			<DockToRightIcon aria-hidden="true" />
		</Sidebar.Trigger>
	);
}
