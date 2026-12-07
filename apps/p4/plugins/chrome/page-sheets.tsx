// The phone's sheets (target §21 "The chrome", phone): the places sheet (where the page is: its path rows, the inert
// ones as text; the app switcher: Home, every app the reader can reach, grouped as on the desktop, then "Pi settings"
// for a reader present at Pi and, at home, an owner's "Use as home for everyone"; from the corner button also the View
// menu's choices and the account's entries) and the View sheet ("This tab", what the top view put into `TopBarSlot`;
// "This workspace", the View menu's choices) and the account sheet (the phone's account button: the person's own page
// and Sign out). Each opens through `useSheet`, so Back closes it first; a pick navigates, the new page taking the
// sheet's entry. Lists are Elanor's side navigation, each entry a link to its address.

import { Button, Separator, SideNavigation } from "@earendil-works/elanor-react";
import {
	type Action,
	followLink,
	homePath,
	LogoutIcon,
	type PageShown,
	type Sheet,
	SheetFrame,
	useAction,
	useLinkHref,
	useMe,
	useMessages,
} from "@earendil-works/p4/v1/web";
import type { MouseEvent, ReactNode } from "react";
import { type Crumbs, crumbPath } from "./breadcrumb.tsx";
import { ErrorLine } from "./error-line.tsx";
import { messages } from "./messages.ts";
import styles from "./page-sheets.module.css";
import { signingOut } from "./sign-out.ts";
import { useSwitcher } from "./switcher.ts";
import { choiceKey, choicePath, useChoiceTitle, type ViewMenuChoices } from "./view-menu.tsx";
import { useSwitcherTexts } from "./workspace-switcher.tsx";

/**
 * The places sheet: where the page is, then the app switcher's Home, apps and Pi settings; with `menu`, the View menu's
 * choices, and with `account`, the person's own page and Sign out (the corner button's, on a phone).
 */
export function PlacesSheet(props: {
	readonly sheet: Sheet;
	readonly title: string;
	readonly page: PageShown;
	readonly crumbs: Crumbs | undefined;
	readonly menu?: ViewMenuChoices | undefined;
	readonly account?: boolean;
}) {
	const { t } = useMessages(messages);
	const { sheet, crumbs, menu } = props;
	const switcher = useSwitcher(props.page);
	const texts = useSwitcherTexts();
	const action = useAction();
	const href = useLinkHref();
	const groups = switcher.groups.map((group) => (
		<SideNavigation.Group data-switcher-group={group.key} key={group.key}>
			<SideNavigation.GroupLabel>{texts.group(group)}</SideNavigation.GroupLabel>
			<SideNavigation.List>
				{group.entries.map((entry) => (
					<Entry
						data={{
							"data-switcher-app": entry.app.app,
							...(entry.kind === "root" ? { "data-switcher-root": entry.root.workspace } : {}),
						}}
						href={href(entry.path)}
						key={entry.key}
						path={entry.path}
					>
						{texts.entry(group, entry)}
					</Entry>
				))}
			</SideNavigation.List>
		</SideNavigation.Group>
	));
	// One group after the apps': Pi settings and "Use as home for everyone".
	const bottom =
		switcher.piSettings === undefined && switcher.setHome === undefined ? null : (
			<SideNavigation.Group>
				{switcher.piSettings === undefined ? null : (
					<SideNavigation.List>
						<Entry data={{ "data-switcher-pi": "" }} href={href(switcher.piSettings)} path={switcher.piSettings}>
							{t("piSettings")}
						</Entry>
					</SideNavigation.List>
				)}
				{switcher.setHome === undefined ? null : (
					<Button
						className={styles.action}
						data-switcher-set-home=""
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => action.run(switcher.setHome!)}
					>
						{t("useAsHome")}
					</Button>
				)}
			</SideNavigation.Group>
		);
	return (
		<SheetFrame onClose={() => sheet.close()} title={props.title}>
			<SideNavigation.Root className={styles.list} data-places-sheet="">
				{crumbs === undefined ? null : (
					<SideNavigation.Group>
						<SideNavigation.GroupLabel>{t("breadcrumb")}</SideNavigation.GroupLabel>
						<SideNavigation.List>
							{crumbs.path.map((row, index) => {
								const path = crumbPath(crumbs, index);
								return path === undefined ? (
									<SideNavigation.Item key={row.workspace}>
										<span className={styles.inert} data-crumb-inert={row.workspace}>
											{row.name}
										</span>
									</SideNavigation.Item>
								) : (
									<Entry
										data={{ "data-crumb": row.workspace }}
										href={href(path)}
										key={row.workspace}
										path={path}
									>
										{row.name}
									</Entry>
								);
							})}
						</SideNavigation.List>
						<Separator />
					</SideNavigation.Group>
				)}
				<SideNavigation.Group>
					<SideNavigation.List>
						<Entry data={{ "data-switcher-home": "" }} href={href(homePath([]))} path={homePath([])}>
							{t("home")}
						</Entry>
					</SideNavigation.List>
				</SideNavigation.Group>
				{groups}
				{bottom}
				{menu === undefined ? null : (
					<>
						<Separator />
						<Choices menu={menu} />
					</>
				)}
				{props.account === true ? (
					<>
						<Separator />
						<AccountGroup action={action} />
					</>
				) : null}
				<ErrorLine text={action.error} />
			</SideNavigation.Root>
		</SheetFrame>
	);
}

/**
 * The account sheet (the phone's account button): who is signed in, their own page and Sign out, its failure under it
 * (the page stays signed in, Sign out offered again).
 */
export function AccountSheet({ sheet }: { readonly sheet: Sheet }) {
	const { t } = useMessages(messages);
	const me = useMe();
	const action = useAction();
	return (
		<SheetFrame onClose={() => sheet.close()} title={me?.kind === "person" ? me.name : t("account")}>
			<SideNavigation.Root className={styles.list} data-account-sheet="">
				<AccountGroup action={action} />
				<ErrorLine text={action.error} />
			</SideNavigation.Root>
		</SheetFrame>
	);
}

/** The account's entries in a sheet: the person's own page, and Sign out through `action`. */
function AccountGroup({ action }: { readonly action: Action }) {
	const { t } = useMessages(messages);
	const href = useLinkHref();
	return (
		<SideNavigation.Group>
			<SideNavigation.GroupLabel>{t("account")}</SideNavigation.GroupLabel>
			<SideNavigation.List>
				<Entry data={{ "data-account-me": "" }} href={href("/me")} path="/me">
					{t("me")}
				</Entry>
			</SideNavigation.List>
			<Button
				className={styles.action}
				data-account-sign-out=""
				disabled={action.pending}
				hierarchy="tertiary"
				iconStart={<LogoutIcon />}
				onClick={() => action.run(signingOut)}
			>
				{t("signOut")}
			</Button>
		</SideNavigation.Group>
	);
}

/**
 * The View sheet: "This tab" (an element `TopBarSlot`s portal into while the sheet is open, given to `onSlot`) when a
 * slot is mounted, and "This workspace" when the page has a View menu.
 */
export function ViewSheet(props: {
	readonly sheet: Sheet;
	readonly slot: boolean;
	readonly onSlot: (element: HTMLElement | null) => void;
	readonly menu: ViewMenuChoices | undefined;
}) {
	const { t } = useMessages(messages);
	const { sheet, menu } = props;
	return (
		<SheetFrame onClose={() => sheet.close()} title={t("view")}>
			<div className={styles.sections} data-view-sheet="">
				{props.slot ? (
					<SideNavigation.Root className={styles.list} data-view-sheet-tab="">
						<SideNavigation.Group>
							<SideNavigation.GroupLabel>{t("thisTab")}</SideNavigation.GroupLabel>
							<div ref={props.onSlot} />
						</SideNavigation.Group>
					</SideNavigation.Root>
				) : null}
				{menu === undefined ? null : (
					<SideNavigation.Root className={styles.list} data-view-sheet-workspace="">
						<Choices menu={menu} />
					</SideNavigation.Root>
				)}
			</div>
		</SheetFrame>
	);
}

/** "This workspace": the View menu's choices as links, the shown one active; a pick navigates, leaving the sheet. */
function Choices({ menu }: { readonly menu: ViewMenuChoices }) {
	const { t } = useMessages(messages);
	const title = useChoiceTitle();
	const href = useLinkHref();
	return (
		<SideNavigation.Group>
			<SideNavigation.GroupLabel>{t("thisWorkspace")}</SideNavigation.GroupLabel>
			<SideNavigation.List>
				{menu.choices.map((choice) => (
					<SideNavigation.Item key={choiceKey(choice)}>
						<SideNavigation.Link
							active={choice === menu.shown}
							data-view-choice={choiceKey(choice)}
							href={href(choicePath(menu, choice))}
							onClick={(event: MouseEvent) => followLink(event, choicePath(menu, choice))}
						>
							{title(choice)}
						</SideNavigation.Link>
					</SideNavigation.Item>
				))}
			</SideNavigation.List>
		</SideNavigation.Group>
	);
}

/**
 * One entry of a sheet's list: a link to `path`, which a plain pick follows on the page (`followLink`), at `href` (the
 * owner's `useLinkHref()` of `path`: under the host's link base where one is given).
 */
function Entry(props: {
	readonly path: string;
	readonly href: string;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	return (
		<SideNavigation.Item>
			<SideNavigation.Link
				{...props.data}
				href={props.href}
				onClick={(event: MouseEvent) => followLink(event, props.path)}
			>
				{props.children}
			</SideNavigation.Link>
		</SideNavigation.Item>
	);
}
