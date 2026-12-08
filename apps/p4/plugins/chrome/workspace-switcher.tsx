// `WorkspaceSwitcher` (the token is `/v1/web`'s, `contract.web.ts`): Elanor's project switcher as the app switcher
// (`switcher.ts`): Home, then every app the reader can reach, grouped (an anchored app reaching two or more workspaces
// with its roots under its title; under "Apps" the global apps and each anchored app reaching one, by title), those on
// the current path first, each a link to its destination; at the bottom "Pi settings" for a reader present at Pi and,
// at home, an owner's "Use as home for everyone", its failure under it. What it reaches off the path is the page
// hold's (`app-reach.tsx`), so opening it fetches nothing.

import { ProjectSwitcher } from "@earendil-works/elanor-react";
import {
	followLink,
	homePath,
	type PageShown,
	useAction,
	useLinkHref,
	useMessages,
	useMessageText,
	usePopup,
} from "@earendil-works/p4/v1/web";
import { type FocusEvent, Fragment, type MouseEvent, type ReactNode, useLayoutEffect, useRef } from "react";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import { type SwitcherEntry, type SwitcherGroup, useSwitcher } from "./switcher.ts";
import styles from "./workspace-switcher.module.css";

/** The switcher of `page`: its trigger names where the page is, its menu Home, the apps and Pi settings. */
export function WorkspaceSwitcherPart({ page }: { readonly page: PageShown }) {
	const { t } = useMessages(messages);
	const switcher = useSwitcher(page);
	const texts = useSwitcherTexts();
	const action = useAction();
	const popup = usePopup();
	const href = useLinkHref();
	const focus = useFocusKept(switcher.groups);
	const groups = switcher.groups.map((group) => (
		<Fragment key={group.key}>
			<ProjectSwitcher.Separator />
			<ProjectSwitcher.Group data-switcher-group={group.key}>
				<ProjectSwitcher.GroupLabel>{texts.group(group)}</ProjectSwitcher.GroupLabel>
				{group.entries.map((entry) => (
					<SwitcherLink
						data={{
							"data-switcher-entry": entry.key,
							"data-switcher-app": entry.app.app,
							...(entry.kind === "root" ? { "data-switcher-root": entry.root.workspace } : {}),
						}}
						href={href(entry.path)}
						key={entry.key}
						path={entry.path}
					>
						{texts.entry(group, entry)}
					</SwitcherLink>
				))}
			</ProjectSwitcher.Group>
		</Fragment>
	));
	// At the menu's bottom, after the groups: Pi settings and "Use as home for everyone".
	const bottom =
		switcher.piSettings === undefined && switcher.setHome === undefined ? null : (
			<>
				<ProjectSwitcher.Separator />
				{switcher.piSettings === undefined ? null : (
					<SwitcherLink
						data={{ "data-switcher-pi": "" }}
						href={href(switcher.piSettings)}
						path={switcher.piSettings}
					>
						{t("piSettings")}
					</SwitcherLink>
				)}
				{switcher.setHome === undefined ? null : (
					<ProjectSwitcher.Item
						closeOnClick={false}
						data-switcher-set-home=""
						disabled={action.pending}
						onClick={() => action.run(switcher.setHome!)}
					>
						{t("useAsHome")}
					</ProjectSwitcher.Item>
				)}
			</>
		);
	return (
		<ProjectSwitcher.Root {...popup}>
			<ProjectSwitcher.Trigger className={styles.trigger} data-switcher="">
				<span className={styles.label}>{switcher.current}</span>
			</ProjectSwitcher.Trigger>
			<ProjectSwitcher.Portal>
				<ProjectSwitcher.Positioner align="start" sideOffset={4}>
					<ProjectSwitcher.Popup data-switcher-popup="" onFocus={focus.onFocus} ref={focus.popup}>
						<SwitcherLink data={{ "data-switcher-home": "" }} href={href(homePath([]))} path={homePath([])}>
							{t("home")}
						</SwitcherLink>
						{groups}
						{bottom}
						<ErrorLine text={action.error} />
					</ProjectSwitcher.Popup>
				</ProjectSwitcher.Positioner>
			</ProjectSwitcher.Portal>
		</ProjectSwitcher.Root>
	);
}

/**
 * Keeps keyboard focus on an entry, not on its place in the menu, when the reach regroups the open menu (an app gaining
 * a second place moves from Apps into a group of its own, its entry mounted anew): the menu's list navigation would
 * focus whichever entry now has the old index, and Enter would open that one. Gives the popup's ref and focus handler.
 */
function useFocusKept(groups: readonly SwitcherGroup[]) {
	const popup = useRef<HTMLDivElement>(null);
	const focused = useRef<string | undefined>(undefined);
	// Read while rendering, before the menu's own effects move focus to the old index.
	const kept = focused.current;
	// biome-ignore lint/correctness/useExhaustiveDependencies: runs when the groups change (the entries moved).
	useLayoutEffect(() => {
		if (kept !== undefined) popup.current?.querySelector<HTMLElement>(`[data-switcher-entry="${kept}"]`)?.focus();
	}, [groups]);
	return {
		popup,
		onFocus: (event: FocusEvent<HTMLElement>) => {
			focused.current = event.target.dataset.switcherEntry;
		},
	};
}

/**
 * A menu entry that is a link to `path`: a plain pick navigates on the page, any other click is the browser's, at
 * `href` (the owner's `useLinkHref()` of `path`: under the host's link base in a frame that gives one, so what Copy
 * Link copies is what a Ctrl click opens).
 */
function SwitcherLink(props: {
	readonly path: string;
	readonly href: string;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	return (
		<ProjectSwitcher.LinkItem
			{...props.data}
			closeOnClick
			href={props.href}
			onClick={(event: MouseEvent) => followLink(event, props.path)}
		>
			{props.children}
		</ProjectSwitcher.LinkItem>
	);
}

/**
 * The switcher's texts: a group's title (an anchored app's title, "Apps" for Apps) and an entry's in its group (under
 * Apps the app's title; in an anchored app's own group its root by its workspace's name: the group names the app).
 */
export function useSwitcherTexts(): {
	readonly group: (group: SwitcherGroup) => string;
	readonly entry: (group: SwitcherGroup, entry: SwitcherEntry) => string;
} {
	const { t } = useMessages(messages);
	const text = useMessageText();
	return {
		group: (group) => (group.kind === "apps" ? t("apps") : text(group.app.title)),
		entry: (group, entry) =>
			group.kind === "apps" || entry.kind === "global" ? text(entry.app.title) : entry.root.name,
	};
}
