// The button beside a tab group's "+" that brings a session's thing back into its area (target §20, "The session
// frame"): a menu of the things living in the session but its fixed parts (`useSessionThings`, as Things · N lists
// them), each by its kind's icon and its name, offered while it isn't open in the area, so a pick never closes
// anything; a listing that failed says so there. Its tip counts them ("2 things not shown"; a failed listing: "This
// session's things"). A pick opens the thing from that group, focused. With nothing to offer there is no button. The menu is `/v1/web`'s: it closes when the page traverses, and keys pressed in it never reach
// the view under it.

import { Button, IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/p4/v1";
import { ErrorLine, LayersIcon, Menu, useKindIcon, useMessages } from "@earendil-works/p4/v1/web";
import type { PaneGroupId } from "@earendil-works/p4/v1/web/layout";
import type { AddPick } from "./area-moves.ts";
import { messages } from "./messages.ts";
import type { SessionTabThings } from "./session-tabs.ts";
import type { SessionThingRows } from "./session-things.tsx";
import styles from "./strip-picker.module.css";
import { StripPicker } from "./strip-picker.tsx";

/** Of the session's `things`, those to offer now: each not in `open` (a listing loading or failed as it is). */
export function recallable(things: SessionThingRows, open: ReadonlySet<ThingId>): SessionThingRows {
	if (things.kind !== "ready") return things;
	return { kind: "ready", rows: things.rows.filter((row) => !open.has(row.thing)) };
}

/** The phone's Layers button: things not already open, or why they couldn't be listed (none while loading). */
export function RecallThingsPicker({
	things,
	onAdd,
}: {
	readonly things: SessionTabThings;
	readonly onAdd: (pick: AddPick) => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	const label = things.kind === "ready" ? t("thingsNotShown", things.rows.length) : t("sessionThingsTitle");
	return (
		<StripPicker
			title={label}
			trigger={
				<IconButton data-coding-recall="">
					<LayersIcon />
				</IconButton>
			}
			onAdd={onAdd}
		>
			{(choose) => (
				<div data-coding-recall-menu="">
					{things.kind === "loading" ? null : things.kind === "failed" ? (
						<div data-coding-recall-failed="">
							<ErrorLine text={`${t("thingsFailed")} ${things.error}`} />
						</div>
					) : (
						things.rows.map(({ thing, kind, name }) => {
							const Icon = iconOf(kind);
							return (
								<Button
									className={styles.item}
									data-coding-recall-item={thing}
									hierarchy="tertiary"
									iconStart={<Icon />}
									key={thing}
									onClick={() => choose({ kind: "thing", thing })}
								>
									{name}
								</Button>
							);
						})
					)}
				</div>
			)}
		</StripPicker>
	);
}

/** The button at group `group`'s end listing `things` (none to offer: no button), a pick opened from that group. */
export function RecallThingsButton({
	group,
	things,
	onAdd,
}: {
	readonly group: PaneGroupId;
	readonly things: SessionThingRows;
	readonly onAdd: (pick: AddPick, group: PaneGroupId) => void;
}) {
	const { t } = useMessages(messages);
	const iconOf = useKindIcon();
	if (things.kind === "loading" || (things.kind === "ready" && things.rows.length === 0)) return null;
	const label = things.kind === "ready" ? t("thingsNotShown", things.rows.length) : t("sessionThingsTitle");
	return (
		<Menu.Root>
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<Menu.Trigger
							render={<IconButton aria-label={label} data-coding-recall={group} hierarchy="tertiary" />}
						/>
					}
				>
					<LayersIcon />
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner>
						<Tooltip.Popup data-coding-recall-tip="">{label}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
			<Menu.Portal>
				<Menu.Positioner align="start" sideOffset={4}>
					<Menu.Popup data-coding-recall-menu="">
						{things.kind === "failed" ? (
							<Menu.Item data-coding-recall-failed="" disabled>
								{`${t("thingsFailed")} ${things.error}`}
							</Menu.Item>
						) : (
							things.rows.map(({ thing, kind, name }) => {
								const Icon = iconOf(kind);
								return (
									<Menu.Item
										data-coding-recall-item={thing}
										icon={<Icon />}
										key={thing}
										onClick={() => onAdd({ kind: "thing", thing }, group)}
									>
										{name}
									</Menu.Item>
								);
							})
						)}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}
