// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the person at the start (the chrome's
// `Account`, the app placing the account itself: their account menu on a desktop, the account sheet with its status
// lines on a phone), then at the end the things switch and ⚙. The things switch is an icon toggle, pressed while the
// tree shows each level's things too, named and tipped by what a press does ("Show things" / "Hide things"), as the
// sidebar's collapse control is; it writes the rail's stored switch (`rail-switches.ts`) through the model. ⚙ opens Pi's
// Settings face in the app (`useLinks().open` with the Settings face, as the session's settings button: the app's
// `~settings` at Pi, a history entry; Pi is on every path the app shows, so no read) for anyone present at Pi, pressed
// while it is open; pressing again closes it. In the collapsed sidebar compact: the person's initial over ⚙, each named
// in a tooltip, and no things switch (the list it would fill is hidden).

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/p4/v1";
import { LayersIcon, SettingsIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { Account, type ChromeVariant } from "@earendil-works/p4/v1/web/chrome";
import type { ReactNode } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/**
 * The foot; `closeGlobal` is the title bar’s Close action only while Global settings shows; `showThings` and
 * `setShowThings` are the rail model's things switch.
 */
export function RailFoot({
	closeGlobal,
	closeDrawer,
	showThings,
	setShowThings,
	variant,
}: {
	readonly closeGlobal: (() => void) | undefined;
	readonly closeDrawer?: (() => void) | undefined;
	readonly showThings: boolean;
	readonly setShowThings: (on: boolean) => void;
	readonly variant: ChromeVariant;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const compact = variant === "compact";
	return (
		<div className={styles.railFoot} data-coding-rail-foot="">
			<Account variant={variant} />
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
			{info?.present === true ? (
				<FootToggle
					compact={compact}
					label={t("globalSettings")}
					mark={{ "data-coding-pi-settings": closeGlobal === undefined ? "off" : "on" }}
					onToggle={() => {
						if (closeGlobal === undefined)
							return links.open({ kind: "workspace", workspace: info.workspace }, SETTINGS_FACE);
						// Opening takes the drawer's history entry. Close replaces the page under it instead.
						closeDrawer?.();
						closeGlobal();
					}}
					pressed={closeGlobal !== undefined}
				>
					<SettingsIcon />
				</FootToggle>
			) : null}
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
