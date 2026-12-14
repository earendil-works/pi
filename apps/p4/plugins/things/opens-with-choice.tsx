// Opens with (target §18 `Settings`, §21) as a row of a Settings face (`OpensWithRow`, a `PickRow`): Default (its view
// by the order, or the app that draws it then, as the page host picks it: "As above: Coding"), its views (the page's
// view choices, Settings aside), and for a workspace the listed apps (an app Opens with holds below: the app draws the
// workspace and everything below it; an app not listed only while it is the one chosen, so the choice shows as it is).
// A thing offers it only with two views or more (with one, Default and that view mean the same): the face asks
// `useOpensWithChoices` first, so a Manage with nothing else to show draws no heading. Read only without the writer
// (the reader holds no Rename there).

import type { OpensWith, ViewId } from "@earendil-works/p4/v1";
import { Apps, type SettingsTarget, useMessages, useMessageText, useRegistry } from "@earendil-works/p4/v1/web";
import { useOpensWith, useViewChoices } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";
import { page } from "./page-messages.ts";
import { PickRow } from "./rows.tsx";

/** One choice: its dropdown value (built once per render, a text key: the dropdown's values are text) and its value. */
export type OpensWithChoice = { readonly key: string; readonly label: string; readonly value: OpensWith };

/** Whether two Opens with values name the same view or app. */
function sameChoice(a: OpensWith, b: OpensWith): boolean {
	if (a === null || b === null) return a === b;
	if (a.kind === "view") return b.kind === "view" && a.view === b.view;
	return b.kind === "app" && a.app === b.app;
}

/** A view id as an Opens with value (`null`: the default). */
export function viewOpensWith(view: ViewId | null): OpensWith {
	return view === null ? null : { kind: "view", view };
}

/**
 * What Opens with offers `target`, set to `opensWith` now: a thing's views when it has two or more, a workspace's
 * views and the registered apps; none where there is nothing to choose.
 */
export function useOpensWithChoices(target: SettingsTarget, opensWith: OpensWith): readonly OpensWithChoice[] {
	const text = useMessageText();
	const viewChoices = useViewChoices(target, "page");
	const registered = useRegistry(Apps);
	// One array while what it is made of stays: the app set now (an unlisted one too), by value.
	const setApp = opensWith?.kind === "app" ? opensWith.app : undefined;
	const thing = target.kind === "thing";
	return useMemo(() => {
		const views: readonly OpensWithChoice[] = (viewChoices ?? []).flatMap((choice) =>
			choice.kind === "view"
				? [{ key: `view ${choice.view}`, label: text(choice.title), value: { kind: "view", view: choice.view } }]
				: [],
		);
		if (thing) return views.length < 2 ? NO_CHOICES : views;
		const apps: readonly OpensWithChoice[] =
			registered === undefined
				? []
				: [...registered.byId.values()]
						.filter(({ value: app }) => app.listed || setApp === app.id)
						.map(({ value: app }) => ({
							key: `app ${app.id}`,
							label: text(app.title),
							value: { kind: "app", app: app.id },
						}));
		return [...views, ...apps];
	}, [viewChoices, registered, setApp, thing, text]);
}

const NO_CHOICES: readonly OpensWithChoice[] = [];

/**
 * Opens with as a row of a Settings face (`PickRow`) over `choices` (`useOpensWithChoices`); nothing where there is
 * nothing to choose.
 */
export function OpensWithRow({
	target,
	choices: all,
	opensWith,
	onChoose,
}: {
	readonly target: SettingsTarget;
	readonly choices: readonly OpensWithChoice[];
	readonly opensWith: OpensWith;
	readonly onChoose: ((next: OpensWith) => void) | undefined;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const aboveApp = useOpensWith(target.kind === "workspace" ? target.workspace : undefined);
	const above = aboveApp === undefined ? undefined : text(aboveApp.title);
	if (all.length === 0) return null;
	const fallback = above === undefined ? t("opensWithDefault") : t("opensWithAbove", above);
	const chosen = opensWith === null ? "" : (all.find((choice) => sameChoice(choice.value, opensWith))?.key ?? "");
	return (
		<PickRow
			data={{ "data-things-opens-with": "" }}
			label={t("opensWith")}
			onPick={
				onChoose === undefined
					? undefined
					: (key) => onChoose(all.find((choice) => choice.key === key)?.value ?? null)
			}
			options={[
				{ value: "", label: fallback },
				...all.map((choice) => ({ value: choice.key, label: choice.label })),
			]}
			value={chosen}
		/>
	);
}
