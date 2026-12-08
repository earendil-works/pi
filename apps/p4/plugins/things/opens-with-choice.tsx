// General's Opens with (target §18 `Settings`, §21): a dropdown of what `target` opens with (`OpensWithChoice`; a
// thing's Settings face shows the same as a row, `OpensWithRow`): Default (its view by the order, or the app that draws
// it then, as the page host picks it: "As above: Coding"), its views (the page's view choices, Settings aside), and for
// a workspace the listed apps (an app Opens with holds below: the app draws the workspace and everything below it; an
// app not listed only while it is the one chosen, so the choice shows as it is). Disabled without the writer (the
// reader holds no Rename there). A thing's Opens with names views only.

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
import { pickApp } from "./app-order.ts";
import { Apps } from "./apps.ts";
import { page } from "./page-messages.ts";
import { PickRow } from "./rows.tsx";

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
			: [...registered.byId.values()]
					.filter(({ value: app }) => app.listed || (opensWith?.kind === "app" && opensWith.app === app.app))
					.map(({ value: app }) => ({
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
 * The title of the app that draws a workspace `target` while its own Opens with is Default, by the page host's rule
 * (`pickApp` over its path with its own Opens with cleared: the deepest app named above); none for a thing, or where no
 * app would draw it.
 */
function useAboveApp(target: SettingsTarget): string | undefined {
	const text = useMessageText();
	const rows = usePathRows(
		target.kind === "workspace" ? { kind: "workspace", workspace: target.workspace } : undefined,
	);
	const registered = useRegistry(Apps);
	if (target.kind !== "workspace" || rows.kind !== "ready") return undefined;
	const own = rows.rows.at(-1);
	if (own === undefined) return undefined;
	const pick = pickApp(DEFAULT_FACE, [...rows.rows.slice(0, -1), { ...own, opensWith: null }], registered);
	return pick.kind === "app" ? text(pick.app.title) : undefined;
}

/** An address naming no app or view. */
const DEFAULT_FACE = { kind: "none" } as const;

/** A view id as an Opens with value (`null`: the default). */
export function viewOpensWith(view: ViewId | null): OpensWith {
	return view === null ? null : { kind: "view", view };
}

/** Opens with of a thing as a row of its Settings face (`PickRow`); nothing for a kind with no views to choose. */
export function OpensWithRow({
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
	const above = useAboveApp(target);
	if (views.length === 0) return null;
	const fallback = above === undefined ? t("opensWithDefault") : t("opensWithAbove", above);
	const chosen = opensWith === null ? "" : (views.find((choice) => sameChoice(choice.value, opensWith))?.key ?? "");
	return (
		<PickRow
			data={{ "data-things-opens-with": "" }}
			label={t("opensWith")}
			onPick={
				onChoose === undefined
					? undefined
					: (key) => onChoose(views.find((choice) => choice.key === key)?.value ?? null)
			}
			options={[
				{ value: "", label: fallback },
				...views.map((choice) => ({ value: choice.key, label: choice.label })),
			]}
			value={chosen}
		/>
	);
}
