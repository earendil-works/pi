// The phone's sheets (target §21 "The chrome", phone): the places sheet, every row in the one row look (`ChoiceRow`):
// Where you are (the path, each row its kind's icon, a step in per level, the current one marked ✓, an inert one not a
// link), View (the View menu's choices as one segmented control), Apps (every app the reader can reach once, the
// drawing one ✓), then one group: "Pi settings" for a reader present at Pi, at home an owner's "Use as home for
// everyone", and from the corner button or an app's own bar the account's entries) and the View sheet ("This tab", what
// the top view put into `TopBarSlot`; "This workspace", the View menu's choices) and the account sheet (the phone's
// account button: the person's own page and Sign out). Each opens through `useSheet`, so Back closes it first; a pick
// navigates, the new page taking the sheet's entry. Lists are Elanor's side navigation, each entry a link to its
// address.

import { Button, SegmentedControl, SideNavigation, Text } from "@earendil-works/elanor-react";
import {
	type Action,
	AppsIcon,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	followLink,
	LogoutIcon,
	navigate,
	type PageShown,
	PersonIcon,
	SettingsIcon,
	type Sheet,
	SheetFrame,
	useAction,
	useKindIcon,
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
	const { sheet, crumbs, menu, page } = props;
	const switcher = useSwitcher(page);
	const texts = useSwitcherTexts();
	const action = useAction();
	const icon = useKindIcon();
	const drawing = page.kind === "app" ? page.app.app : undefined;
	const path = crumbs?.path ?? [];
	return (
		<SheetFrame onClose={() => sheet.close()} title={props.title}>
			<div className={styles.groups} data-places-sheet="">
				{crumbs === undefined ? null : (
					<section className={styles.group}>
						<Text className={styles.label}>{t("whereYouAre")}</Text>
						<ChoiceList>
							{path.map((row, index) => {
								const to = crumbPath(crumbs, index);
								const current = index === path.length - 1 && crumbs.end === undefined;
								return (
									<ChoiceRow
										current={current}
										data={
											to === undefined
												? { "data-crumb-inert": row.workspace }
												: { "data-crumb": row.workspace }
										}
										depth={index}
										end={current ? <CheckIcon /> : undefined}
										href={to}
										Icon={icon(row.kind)}
										key={row.workspace}
										name={row.name}
									/>
								);
							})}
							{crumbs.end === undefined ? null : (
								<ChoiceRow
									current
									depth={path.length}
									end={<CheckIcon />}
									Icon={undefined}
									key="end"
									name={crumbs.end}
								/>
							)}
						</ChoiceList>
					</section>
				)}
				{menu === undefined || menu.choices.length < 2 ? null : (
					<section className={styles.group}>
						<Text className={styles.label}>{t("view")}</Text>
						<ViewChoices menu={menu} />
					</section>
				)}
				<section className={styles.group}>
					<Text className={styles.label}>{t("apps")}</Text>
					<ChoiceList>
						{switcher.groups.flatMap((group) =>
							group.entries.map((entry) => (
								<ChoiceRow
									current={entry.app.app === drawing && entry.kind === "global"}
									data={{
										"data-switcher-app": entry.app.app,
										...(entry.kind === "root" ? { "data-switcher-root": entry.root.workspace } : {}),
									}}
									end={entry.app.app === drawing && entry.kind === "global" ? <CheckIcon /> : undefined}
									href={entry.path}
									Icon={entry.app.Icon}
									key={entry.key}
									name={texts.entry(group, entry)}
								/>
							)),
						)}
					</ChoiceList>
				</section>
				<section className={styles.group}>
					<ChoiceList>
						{switcher.piSettings === undefined ? null : (
							<ChoiceRow
								data={{ "data-switcher-pi": "" }}
								href={switcher.piSettings}
								Icon={SettingsIcon}
								name={t("piSettings")}
							/>
						)}
						{switcher.setHome === undefined ? null : (
							<ChoiceRow
								data={{ "data-switcher-set-home": "" }}
								Icon={AppsIcon}
								name={t("useAsHome")}
								// The owner's call; a refusal shows under the list.
								onChoose={() => {
									const setHome = switcher.setHome;
									if (setHome !== undefined && !action.pending) action.run(setHome);
								}}
							/>
						)}
						{props.account === true ? (
							<>
								<ChoiceRow data={{ "data-account-me": "" }} href="/me" Icon={PersonIcon} name={t("me")} />
								<ChoiceRow
									data={{ "data-account-sign-out": "" }}
									Icon={LogoutIcon}
									name={t("signOut")}
									onChoose={() => {
										if (!action.pending) action.run(signingOut);
									}}
								/>
							</>
						) : null}
					</ChoiceList>
				</section>
				<ErrorLine text={action.error} />
			</div>
		</SheetFrame>
	);
}

/** The View menu's choices as one segmented control, the shown one selected; a pick navigates, leaving the sheet. */
function ViewChoices({ menu }: { readonly menu: ViewMenuChoices }) {
	const title = useChoiceTitle();
	return (
		<SegmentedControl.Root
			onValueChange={(value: string[]) => {
				const choice = menu.choices.find((each) => choiceKey(each) === value[0]);
				if (choice !== undefined && choice !== menu.shown) navigate(choicePath(menu, choice));
			}}
			value={menu.shown === undefined ? [] : [choiceKey(menu.shown)]}
		>
			{menu.choices.map((choice) => (
				<SegmentedControl.Item
					data-view-choice={choiceKey(choice)}
					key={choiceKey(choice)}
					value={choiceKey(choice)}
				>
					{title(choice)}
				</SegmentedControl.Item>
			))}
		</SegmentedControl.Root>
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
