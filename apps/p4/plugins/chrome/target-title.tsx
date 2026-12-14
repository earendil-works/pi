// The title of a page no app draws (target §21 "The chrome": a thing, workspace, person or group opened alone), in the
// window's title bar as an app names its screens: its view by the kind's icon and its name, with ⚙ at the bar's end
// when Settings is one of its views, a push to its Settings face; that face by the Settings path (`SettingsPath`, the
// name renamed in place) with × at the bar's end, back to its view in place, so no entry names the face. No other view
// here: the app's rail and the address are the map.

import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import {
	CloseIcon,
	locatedThing,
	SettingsIcon,
	SettingsPath,
	type SettingsTarget,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { type PageShown, useViewChoices } from "@earendil-works/p4/v1/web/kit";
import type { ReactElement } from "react";
import { messages } from "./messages.ts";
import styles from "./target-title.module.css";
import { TitleBarItemPart, TitleBarTitlePart } from "./title-bar-items.tsx";

/** A target page as the frame shows it. */
type TargetPage = Extract<PageShown, { readonly kind: "target" }>;

/** The title and the Settings control of `page`, a target no app draws (see the file's head). */
export function TargetTitle({ page }: { readonly page: TargetPage }) {
	const { target } = page;
	return page.face.kind === "settings" && (target.kind === "thing" || target.kind === "workspace") ? (
		<SettingsTitle page={page} target={target} />
	) : (
		<ViewTitle page={page} />
	);
}

const SETTINGS = { kind: "settings" } as const;

/** `page`'s view: its kind's icon and its name, ⚙ where Settings is one of its views. */
function ViewTitle({ page }: { readonly page: TargetPage }) {
	const { t } = useMessages(messages);
	const choices = useViewChoices(page.target, "page");
	const links = useLinks();
	const Icon = useThingIcon(page);
	const names = useNames();
	const last = page.path.at(-1);
	const name = page.end ?? (last === undefined ? "" : names.place(last.kind, last.name));
	const offered = choices?.some((choice) => choice.kind === "settings") === true;
	return (
		<>
			<TitleBarTitlePart
				icon={Icon === undefined ? undefined : <Icon />}
				title={
					<span className={styles.name} data-target-title="">
						{name}
					</span>
				}
			/>
			{offered ? (
				<BarButton
					data={{ "data-target-settings": "" }}
					label={t("settingsOf", name)}
					onClick={() => links.open(page.target, SETTINGS)}
				>
					<SettingsIcon />
				</BarButton>
			) : null}
		</>
	);
}

const DEFAULT = { kind: "default" } as const;

/** `page`'s Settings face of `target`: its Settings path, × back to its view unless Settings is all it has. */
function SettingsTitle({ page, target }: { readonly page: TargetPage; readonly target: SettingsTarget }) {
	const { t } = useMessages(messages);
	const choices = useViewChoices(target, "page");
	const links = useLinks();
	return (
		<>
			<TitleBarTitlePart title={<SettingsPath path={page.path} target={target} />} />
			{choices?.length === 1 ? null : (
				<BarButton
					data={{ "data-target-settings-close": "" }}
					label={t("closeSettings")}
					onClick={() => links.replace(target, DEFAULT)}
				>
					<CloseIcon />
				</BarButton>
			)}
		</>
	);
}

/** A thing's kind icon, once located (none for a workspace, a person, a group, or while it loads). */
function useThingIcon(page: TargetPage) {
	const iconOf = useKindIcon();
	const { target } = page;
	const located = useLocate(target.kind === "thing" ? target : undefined);
	if (target.kind !== "thing") return undefined;
	const row = locatedThing(located);
	return row === undefined ? undefined : iconOf(row.kind);
}

/** An icon button at the bar's end named `label`, also in a tooltip; a touch target on a phone. */
function BarButton({
	label,
	data,
	onClick,
	children,
}: {
	readonly label: string;
	readonly data: Readonly<Record<`data-${string}`, string>>;
	readonly onClick: () => void;
	readonly children: ReactElement;
}) {
	return (
		<TitleBarItemPart slot="trailing">
			<Tooltip.Root>
				<Tooltip.Trigger
					render={
						<IconButton
							aria-label={label}
							className={styles.button}
							hierarchy="tertiary"
							onClick={onClick}
							{...data}
						/>
					}
				>
					{children}
				</Tooltip.Trigger>
				<Tooltip.Portal>
					<Tooltip.Positioner>
						<Tooltip.Popup>{label}</Tooltip.Popup>
					</Tooltip.Positioner>
				</Tooltip.Portal>
			</Tooltip.Root>
		</TitleBarItemPart>
	);
}
