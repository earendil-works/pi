// The title row of a page no app draws (target §21 "The chrome": a thing, workspace, person or group opened alone).
// The Settings face draws no head of its own, so the thing's name is renamed in place here. ⚙ pressed goes back to
// the view replacing the address: Back goes where the Settings face was opened from. No way up and no other view
// here: the app's rail and the address are the map.

import {
	locatedThing,
	ThingTitle,
	TitleRow,
	useKindIcon,
	useLinks,
	useLocate,
	useMessages,
	useNames,
} from "@earendil-works/p4/v1/web";
import { type PageShown, useViewChoices } from "@earendil-works/p4/v1/web/kit";
import { messages } from "./messages.ts";
import styles from "./target-title.module.css";

/** The title row of `page`, a target no app draws. */
export function TargetTitle({ page }: { readonly page: Extract<PageShown, { readonly kind: "target" }> }) {
	const { t } = useMessages(messages);
	const choices = useViewChoices(page.target, "page");
	const Icon = useThingIcon(page);
	const names = useNames();
	const last = page.path.at(-1);
	const name = page.end ?? (last === undefined ? "" : names.place(last.kind, last.name));
	const settings = page.face.kind === "settings";
	const offered = choices?.some((choice) => choice.kind === "settings") === true;
	// Settings alone: the face shows already, and there is nothing to go back to.
	const only = settings && choices?.length === 1;
	const links = useLinks();
	const toggle = () => {
		// The target's workspace is on the shown path: both move with no read.
		if (settings) links.replace(page.target, DEFAULT);
		else links.open(page.target, SETTINGS);
	};
	return (
		<div className={styles.row}>
			<TitleRow
				data={{ "data-target-title": "" }}
				gear={
					offered
						? {
								label: t("settingsOf", name),
								shown: settings,
								only,
								onToggle: toggle,
								data: { "data-target-settings": settings ? "on" : "off" },
							}
						: undefined
				}
				level={1}
				mark={
					Icon === undefined ? undefined : (
						<span className={styles.icon}>
							<Icon />
						</span>
					)
				}
				name={name}
				title={
					settings && page.target.kind === "thing" ? (
						<ThingTitle thing={page.target.thing} workspace={page.target.workspace} />
					) : undefined
				}
			/>
		</div>
	);
}

const DEFAULT = { kind: "default" } as const;

const SETTINGS = { kind: "settings" } as const;

/** A thing's kind icon, once located (none for a workspace, a person, a group, or while it loads). */
function useThingIcon(page: Extract<PageShown, { readonly kind: "target" }>) {
	const iconOf = useKindIcon();
	const { target } = page;
	const located = useLocate(target.kind === "thing" ? target : undefined);
	if (target.kind !== "thing") return undefined;
	const row = locatedThing(located);
	return row === undefined ? undefined : iconOf(row.kind);
}
