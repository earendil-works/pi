// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the sidebar's collapse control (a desktop's),
// the things switch and ⚙ (named Settings). ⚙ opens Pi's Settings face with no read: Pi is on every path the app shows;
// its You group leads on to the person's own modal route, so the one gear reaches both. The collapsed sidebar has no
// things switch: the list it would fill is hidden; its ⚙ moves above the control, so the control stays where it was,
// at the foot's bottom start.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/p4/v1";
import { LayersIcon, SettingsIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** What the foot gets: where it is drawn, and the Global settings' Close and the rail model's things switch. */
export type RailFootProps = {
	/** The desktop's sidebar, `collapsed` or not, with its `collapse` control; or the phone's drawer, which `close`s. */
	readonly frame:
		| { readonly kind: "sidebar"; readonly collapsed: boolean; readonly collapse: ReactNode }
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
			<FootToggle
				compact={compact}
				label={t("settings")}
				mark={{ "data-coding-pi-settings": closeGlobal === undefined ? "off" : "on" }}
				onToggle={() => {
					if (closeGlobal === undefined)
						return links.open({ kind: "workspace", workspace: info.workspace }, SETTINGS_FACE);
					// Opening takes the drawer's history entry. Close replaces the page under it instead.
					if (frame.kind === "drawer") frame.close();
					closeGlobal();
				}}
				pressed={closeGlobal !== undefined}
			>
				<SettingsIcon />
			</FootToggle>
		) : null;
	// The collapse control keeps its slot (the second child) in both states, so React keeps the element and its focus.
	return (
		<div className={styles.railFoot} data-coding-rail-foot="">
			{compact ? settings : null}
			{frame.kind === "sidebar" ? frame.collapse : null}
			{compact ? null : (
				<FootToggle
					compact={false}
					label={t(showThings ? "hideThings" : "showThings")}
					mark={{ "data-coding-things-switch": showThings ? "on" : "off" }}
					onToggle={() => setShowThings(!showThings)}
					pressed={showThings}
				>
					<LayersIcon />
				</FootToggle>
			)}
			{compact ? null : settings}
		</div>
	);
}

/** What the foot reads of Pi. */
const INFO = ["info"] as const;

const SETTINGS_FACE = { kind: "settings" } as const;

/**
 * One of the foot's icon toggles, pressed while `pressed`, named and tipped by `label` (the tip beside the compact
 * rail, above the foot otherwise); `mark` is its test hook.
 */
function FootToggle({
	label,
	pressed,
	compact,
	mark,
	onToggle,
	children,
}: {
	readonly label: string;
	readonly pressed: boolean;
	readonly compact: boolean;
	readonly mark: { readonly [attribute: `data-${string}`]: string };
	readonly onToggle: () => void;
	readonly children: ReactNode;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						{...mark}
						aria-label={label}
						aria-pressed={pressed}
						className={styles.gear}
						hierarchy="tertiary"
						onClick={onToggle}
					/>
				}
			>
				{children}
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side={compact ? "inline-end" : "top"}>
					<Tooltip.Popup data-coding-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
