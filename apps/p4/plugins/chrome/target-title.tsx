// The title row of a page no app draws (target §21 "The chrome"; a thing, a workspace, a person or a group opened
// alone): what it shows named, as an app's header names it (a thing's kind icon and its name, else the name), "·
// Settings" after it while its Settings face shows (a thing's name then its title renamed in place, `ThingTitle`: the
// face draws no head of its own), and ⚙ at the row's end when Settings is one of its choices: off, a
// push to its Settings face; on (pressed), back to its view in place (the address replaced: Back goes where the
// Settings face was opened from). A target whose only face is Settings shows it on and inert. No way up here and no
// other view: the app's rail and the address are the map (the Settings face has its own one step up, "‹ <place>
// Settings"). The row is the one title row (`TitleRow`), as an app's header.

import {
	navigate,
	type PageShown,
	redirect,
	ThingTitle,
	TitleRow,
	targetPath,
	useKindIcon,
	useLocate,
	useMessages,
	useNames,
	useViewChoices,
} from "@earendil-works/p4/v1/web";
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
	const ids = page.path.map(({ workspace }) => workspace);
	const toggle = () => {
		if (settings) redirect(targetPath(ids, page.target, NO_FACE));
		else navigate(targetPath(ids, page.target, SETTINGS));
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

const NO_FACE = { kind: "none" } as const;

const SETTINGS = { kind: "settings" } as const;

/** A thing's kind icon, once located (none for a workspace, a person, a group, or while it loads). */
function useThingIcon(page: Extract<PageShown, { readonly kind: "target" }>) {
	const iconOf = useKindIcon();
	const { target } = page;
	const located = useLocate(target.kind === "thing" ? target : undefined);
	if (target.kind !== "thing" || located.kind !== "ready") return undefined;
	return located.placement === "here" || located.placement === "above" || located.placement === "hidden"
		? iconOf(located.row.kind)
		: undefined;
}
