// General's Opens with (target §18 `Settings`, §21): a dropdown of what `target` opens with: Default (its view by the
// order, or the app an Opens with on a row above names: "As above: Coding"), its views (the page's view choices,
// Settings aside), and for a workspace the registered apps (an app Opens with holds below: the app draws the workspace
// and everything below it). Disabled without the writer (the reader holds no Rename there). A thing's Opens with names
// views only.

import { Dropdown } from "@earendil-works/elanor-react";
import type { OpensWith, ViewId } from "@earendil-works/p4/v1";
import {
	type SettingsTarget,
	useMessages,
	useMessageText,
	usePathRows,
	useRegistry,
	useViewChoices,
} from "@earendil-works/p4/v1/web";
import { Apps } from "./apps.ts";
import { page } from "./page-messages.ts";

/** One choice: its dropdown value (built once per render, a text key: the dropdown's values are text) and its value. */
type Choice = { readonly key: string; readonly label: string; readonly value: OpensWith };

/** Opens with of `target`, showing `opensWith`; `onChoose` writes another (none: shown disabled). */
export function OpensWithChoice({
	target,
	opensWith,
	onChoose,
}: {
	readonly target: SettingsTarget;
	readonly opensWith: OpensWith;
	readonly onChoose: ((next: OpensWith) => void) | undefined;
}) {
	const { t } = useMessages(page);
	const text = useMessageText();
	const views: readonly Choice[] = (useViewChoices(target, "page") ?? []).flatMap((choice) =>
		choice.kind === "view"
			? [{ key: `view ${choice.view}`, label: text(choice.title), value: { kind: "view", view: choice.view } }]
			: [],
	);
	const registered = useRegistry(Apps);
	const apps: readonly Choice[] =
		target.kind !== "workspace" || registered === undefined
			? []
			: [...registered.byId.values()].map(({ value: app }) => ({
					key: `app ${app.app}`,
					label: text(app.title),
					value: { kind: "app", app: app.app },
				}));
	const above = useAboveApp(target);
	const fallback = above === undefined ? t("opensWithDefault") : t("opensWithAbove", above);
	if (views.length === 0 && apps.length === 0) return null;
	const all = [...views, ...apps];
	const chosen = opensWith === null ? "" : (all.find((choice) => sameChoice(choice.value, opensWith))?.key ?? "");
	const item = (choice: Choice) => (
		<Dropdown.Item data-things-opens-with-item={choice.key} key={choice.key} value={choice.key}>
			<Dropdown.ItemText>{choice.label}</Dropdown.ItemText>
		</Dropdown.Item>
	);
	return (
		<Dropdown.Root
			disabled={onChoose === undefined}
			items={[{ value: "", label: fallback }, ...all.map((choice) => ({ value: choice.key, label: choice.label }))]}
			onValueChange={(key: string | null) => onChoose?.(all.find((choice) => choice.key === key)?.value ?? null)}
			value={chosen}
		>
			<Dropdown.Label>{t("opensWith")}</Dropdown.Label>
			<Dropdown.Trigger data-things-opens-with="">
				<Dropdown.Value />
				<Dropdown.Icon />
			</Dropdown.Trigger>
			<Dropdown.Portal>
				<Dropdown.Positioner>
					<Dropdown.Popup>
						<Dropdown.List>
							<Dropdown.Item data-things-opens-with-item="" value="">
								<Dropdown.ItemText>{fallback}</Dropdown.ItemText>
							</Dropdown.Item>
							{views.length === 0 ? null : (
								<Dropdown.Group>
									<Dropdown.GroupLabel>{t("opensWithViews")}</Dropdown.GroupLabel>
									{views.map(item)}
								</Dropdown.Group>
							)}
							{apps.length === 0 ? null : (
								<Dropdown.Group>
									<Dropdown.GroupLabel>{t("opensWithApps")}</Dropdown.GroupLabel>
									{apps.map(item)}
								</Dropdown.Group>
							)}
						</Dropdown.List>
					</Dropdown.Popup>
				</Dropdown.Positioner>
			</Dropdown.Portal>
		</Dropdown.Root>
	);
}

/** Whether two Opens with values name the same view or app. */
function sameChoice(a: OpensWith, b: OpensWith): boolean {
	if (a === null || b === null) return a === b;
	if (a.kind === "view") return b.kind === "view" && a.view === b.view;
	return b.kind === "app" && a.app === b.app;
}

/**
 * The title of the app an Opens with on a row above a workspace `target` names (the nearest such row: it draws the
 * workspace while its own Opens with is Default), registered; none for a thing, or with none above.
 */
function useAboveApp(target: SettingsTarget): string | undefined {
	const text = useMessageText();
	const rows = usePathRows(
		target.kind === "workspace" ? { kind: "workspace", workspace: target.workspace } : undefined,
	);
	const registered = useRegistry(Apps);
	if (target.kind !== "workspace" || rows.kind !== "ready" || registered === undefined) return undefined;
	// The rows end at the workspace itself: its own Opens with is the dropdown's value.
	for (let at = rows.rows.length - 2; at >= 0; at--) {
		const opensWith = rows.rows[at]!.opensWith;
		if (opensWith?.kind !== "app") continue;
		const app = registered.byId.get(opensWith.app)?.value;
		if (app !== undefined) return text(app.title);
	}
	return undefined;
}

/** A view id as an Opens with value (`null`: the default). */
export function viewOpensWith(view: ViewId | null): OpensWith {
	return view === null ? null : { kind: "view", view };
}
