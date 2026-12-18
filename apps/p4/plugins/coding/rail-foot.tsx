// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the Pi mark, Collapse (desktop only),
// the things switch and Settings. The gear opens Pi's Settings face, whose You group leads to the person's
// settings. In the compact rail, Inbox and Settings sit above the expand control. The control keeps its JSX slot.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/p4/v1";
import {
	InboxIcon,
	LayersIcon,
	PiMark,
	SettingsIcon,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import styles from "./coding.module.css";
import { messages } from "./messages.ts";
import { useRailInbox } from "./rail-inbox.tsx";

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
	// The collapse control keeps its JSX slot in both states, so React keeps the element and its focus.
	return (
		<div className={styles.railFoot} data-coding-rail-foot="">
			<span className={styles.footMark} data-coding-pi-mark="">
				<PiMark size={20} />
			</span>
			{compact ? <CompactInbox /> : null}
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

/** Inbox moves here when the desktop rail collapses. */
function CompactInbox() {
	const inbox = useRailInbox();
	if (inbox === undefined) return null;
	return (
		<FootToggle
			className={styles.inboxEntry}
			compact
			current={inbox.current}
			label={inbox.label}
			mark={{ "data-coding-inbox-entry": "" }}
			onToggle={inbox.open}
		>
			<InboxIcon />
			{inbox.badge}
		</FootToggle>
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
	current,
	className = styles.gear,
}: {
	readonly label: string;
	readonly pressed?: boolean;
	readonly compact: boolean;
	readonly mark: { readonly [attribute: `data-${string}`]: string };
	readonly onToggle: () => void;
	readonly children: ReactNode;
	readonly current?: boolean;
	readonly className?: string;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						{...mark}
						aria-current={current ? "page" : undefined}
						aria-label={label}
						aria-pressed={pressed}
						className={className}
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
