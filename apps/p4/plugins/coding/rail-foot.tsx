// The rail's foot (target §20, "The rail"; on a phone the drawer's foot): the sidebar's collapse control (a desktop's),
// the things switch, Inbox and Settings. The gear opens Pi's Settings face, whose You group leads to the person's
// settings. In the compact rail, Inbox and Settings sit above the expand control. The control keeps its JSX slot.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/p4/v1";
import { LayersIcon, SettingsIcon, useLinks, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import type { ReactNode, Ref } from "react";
import styles from "./coding.module.css";
import { InboxIcon } from "./inbox-parts.tsx";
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
	readonly inbox?: {
		readonly open: () => void;
		readonly count: number | undefined;
		readonly entryRef?: Ref<HTMLButtonElement>;
	};
};

/** The foot (see the file's head). */
export function RailFoot({ frame, closeGlobal, showThings, setShowThings, inbox }: RailFootProps) {
	const { t, locale } = useMessages(messages);
	const links = useLinks();
	// Pi: the page's one hold (the chrome holds it for the page's life).
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const info = pi.kind === "ready" ? pi.held.data.info : undefined;
	const compact = frame.kind === "sidebar" && frame.collapsed;
	const count = inbox?.count;
	const number = count === undefined ? undefined : new Intl.NumberFormat(locale).format(count);
	const inboxEntry =
		inbox === undefined ? null : (
			<FootToggle
				buttonRef={inbox.entryRef}
				className={styles.inboxEntry}
				compact={compact}
				label={number === undefined ? t("inbox") : t("inboxCount", number, count === 1)}
				mark={{ "data-coding-inbox-entry": "" }}
				onToggle={inbox.open}
			>
				<InboxIcon />
				{count !== undefined && count > 0 ? (
					<span aria-hidden="true" className={styles.inboxBadge} data-coding-inbox-badge={count}>
						{count > 99 ? t("inboxBadgeOverflow") : number}
					</span>
				) : null}
			</FootToggle>
		);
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
			{compact ? inboxEntry : null}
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
			{compact ? null : inboxEntry}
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
	buttonRef,
	className = styles.gear,
}: {
	readonly label: string;
	readonly pressed?: boolean;
	readonly compact: boolean;
	readonly mark: { readonly [attribute: `data-${string}`]: string };
	readonly onToggle: () => void;
	readonly children: ReactNode;
	readonly buttonRef?: Ref<HTMLButtonElement>;
	readonly className?: string;
}) {
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						{...mark}
						aria-label={label}
						aria-pressed={pressed}
						className={className}
						hierarchy="tertiary"
						onClick={onToggle}
						ref={buttonRef}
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
