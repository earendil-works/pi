// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the person at the start (the chrome's
// `Account`, the app placing the account itself: their account menu on a desktop, the account sheet with its status
// lines on a phone) and at the end ⚙, Pi's Settings face in the app (`useLinks().open` with the Settings face, as the
// session's settings button: the app's `~settings` at Pi, a history entry; Pi is on every path the app shows, so no read) for
// anyone present at Pi, marked current while it is open. In the collapsed sidebar compact: the person's initial over ⚙,
// each named in a tooltip.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { SettingsIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { Account, type ChromeVariant } from "@earendil-works/p4/v1/web/chrome";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";

/** The foot; `settingsOf` the place whose Settings face shows now, `variant` the account's form. */
export function RailFoot({
	settingsOf,
	variant,
}: {
	readonly settingsOf: WorkspaceId | undefined;
	readonly variant: ChromeVariant;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const piSettings = info !== undefined && settingsOf === info.workspace;
	return (
		<div className={styles.railFoot} data-coding-rail-foot="">
			<Account variant={variant} />
			{info?.present === true ? (
				<Gear
					label={t("globalSettings")}
					compact={variant === "compact"}
					onOpen={() => links.open({ kind: "workspace", workspace: info.workspace }, SETTINGS)}
					open={piSettings}
				/>
			) : null}
		</div>
	);
}

/** What the foot reads of Pi. */
const INFO = ["info"] as const;

const SETTINGS = { kind: "settings" } as const;

/**
 * Pi's ⚙: current while its Settings face shows, else opening it; the tooltip sits beside the compact rail.
 */
function Gear({
	label,
	open,
	compact,
	onOpen,
}: {
	readonly label: string;
	readonly open: boolean;
	readonly compact: boolean;
	readonly onOpen: () => void;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={label}
						aria-current={open ? "page" : undefined}
						className={styles.gear}
						data-coding-pi-settings={open ? "on" : "off"}
						hierarchy="tertiary"
						onClick={open ? undefined : onOpen}
					/>
				}
			>
				<SettingsIcon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side={compact ? "inline-end" : "top"}>
					<Tooltip.Popup data-coding-tip="">{label}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
