// The rail's foot (target §20, "The rail") contains the Pi mark, Collapse on desktop or the command menu on a phone,
// the things switch and Settings. The gear opens Pi's Settings face, whose You group leads to the person's
// settings. In the compact rail, Settings sits above Expand.

import { Sidebar, Stack } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/p4/v1";
import {
	DockToRightIcon,
	LayersIcon,
	PiMark,
	SettingsIcon,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { CommandMenuButton } from "@earendil-works/p4/v1/web/commands";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import rail from "./rail.module.css";
import { RailIconButton } from "./rail-icon-button.tsx";

/** What the foot gets: where it is drawn, and the Global settings' Close and the rail model's things switch. */
export type RailFootProps = {
	/** The sidebar's collapsed state or the phone drawer's close action. */
	readonly frame:
		| { readonly kind: "sidebar"; readonly collapsed: boolean }
		| { readonly kind: "drawer"; readonly close: () => void };
	/** Close of Global settings, only while they show. */
	readonly closeGlobal: (() => void) | undefined;
	readonly showThings: boolean;
	readonly setShowThings: (on: boolean) => void;
};

/** The foot (see the file's head). */
export function RailFoot({ frame, closeGlobal, showThings, setShowThings }: RailFootProps) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const compact = frame.kind === "sidebar" && frame.collapsed;
	const settings =
		info?.present === true ? (
			<RailIconButton
				aria-pressed={closeGlobal !== undefined}
				className={styles.gear}
				data-coding-pi-settings={closeGlobal === undefined ? "off" : "on"}
				label={t("settings")}
				onClick={() => {
					if (closeGlobal === undefined)
						return links.open({ kind: "workspace", workspace: info.workspace }, SETTINGS_FACE);
					// Opening takes the drawer's history entry. Close replaces the page under it instead.
					if (frame.kind === "drawer") frame.close();
					closeGlobal();
				}}
				side={compact ? "inline-end" : "top"}
			>
				<SettingsIcon />
			</RailIconButton>
		) : null;
	// The collapse control keeps its JSX slot in both states, so React keeps the element and its focus.
	return (
		<Stack
			align="center"
			className={`${rail.controls} ${styles.railFoot}`}
			data-coding-rail-foot=""
			direction={compact ? "column" : "row"}
			gap="small"
		>
			<span className={styles.footMark} data-coding-pi-mark="">
				<PiMark size={20} />
			</span>
			{compact ? settings : null}
			{frame.kind === "sidebar" ? <Collapse collapsed={compact} /> : <CommandMenuButton onPress={frame.close} />}
			{compact ? null : (
				<RailIconButton
					aria-pressed={showThings}
					className={`${styles.gear} ${styles.thingsSwitch}`}
					data-coding-things-switch={showThings ? "on" : "off"}
					label={t(showThings ? "hideThings" : "showThings")}
					onClick={() => setShowThings(!showThings)}
					side="top"
				>
					<LayersIcon />
				</RailIconButton>
			)}
			{compact ? null : settings}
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

/** What the foot reads of Pi. */
const INFO = ["info"] as const;

const SETTINGS_FACE = { kind: "settings" } as const;
