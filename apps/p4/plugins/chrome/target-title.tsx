// The title row of a page no app draws (target §21 "The chrome"; a thing, a workspace, a person or a group opened
// alone): what it shows named, as an app's header names it (a thing's kind icon and its name, else the name), "·
// Settings" after it while its Settings face shows (a thing's name then its title renamed in place, `ThingTitle`: the
// face draws no head of its own), and ⚙ at the row's end when Settings is one of its choices: off, a
// push to its Settings face; on (pressed), back to its view in place (the address replaced: Back goes where the
// Settings face was opened from). A target whose only face is Settings shows it on and inert. No way up and no other
// view: the app's rail and the address are the map.

import { Heading, IconButton } from "@earendil-works/elanor-react";
import {
	navigate,
	type PageShown,
	redirect,
	SettingsIcon,
	ThingTitle,
	targetPath,
	useKindIcon,
	useLocate,
	useMessages,
	useViewChoices,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";
import styles from "./target-title.module.css";

/** The title row of `page`, a target no app draws. */
export function TargetTitle({ page }: { readonly page: Extract<PageShown, { readonly kind: "target" }> }) {
	const { t } = useMessages(messages);
	const choices = useViewChoices(page.target, "page");
	const Icon = useThingIcon(page);
	const name = page.end ?? page.path.at(-1)?.name ?? "";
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
		<div className={styles.row} data-target-title="">
			<span className={styles.title}>
				{Icon === undefined ? null : (
					<span className={styles.icon}>
						<Icon />
					</span>
				)}
				<Heading className={styles.name} level={1} size={5}>
					<span className={styles.nameText}>
						{settings && page.target.kind === "thing" ? (
							<ThingTitle thing={page.target.thing} workspace={page.target.workspace} />
						) : (
							name
						)}
					</span>
					{settings ? <span className={styles.face}>{` · ${t("settings")}`}</span> : null}
				</Heading>
			</span>
			{offered ? (
				<IconButton
					aria-disabled={only ? true : undefined}
					aria-label={t("settingsOf", name)}
					aria-pressed={settings}
					className={styles.gear}
					data-target-settings={settings ? "on" : "off"}
					hierarchy="tertiary"
					onClick={only ? undefined : toggle}
				>
					<SettingsIcon />
				</IconButton>
			) : null}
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
