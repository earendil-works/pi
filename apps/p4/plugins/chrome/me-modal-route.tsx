// The person's own modal route (target §10, §21 "Modal routes"): their profile, their preferences and their sign-ins,
// over whatever page shows, and Sign out; only they see it. The account opens it. Its head is the person on one line
// (their initial, their name, the dialog's title; their role is the profile's); its sections are listed in groups under
// small headings: You (Profile), Your preferences (Preferences: every preference's row, by its group), Sign-ins and
// security (Sign-ins), then Sign out. On a desktop a modal of one size whatever its section: the head, the groups in a
// side navigation and Sign out at its foot, the chosen section beside them under its heading and the close button, the
// section's link focused as it opens. On a phone a sheet at the window's height, in pages: the head, the groups as rows
// and Sign out below them, then a section with Back to them. A failed Sign out shows under it, kept while the modal
// route shows: the page stays signed in and Sign out stays offered. The section is the modal route's piece of the
// address, chosen in place (the modal route is one history entry) at both widths, so a reload, a copied link and a
// change of width keep it; a change of width swaps the modal for the sheet, and what a section drew (an open sheet, its
// scroll) goes with it. "This browser" marks the sign-in of the token the page started with, wherever it falls in the
// server's order.

import { Button, Drawer, Heading, IconButton, Modal, SideNavigation } from "@earendil-works/elanor-react";
import type { Context, MessageData } from "@earendil-works/p4/v1";
import { type MySignIn, MySignIns } from "@earendil-works/p4/v1/sign-in";
import {
	type Action,
	ActionRow,
	ArrowBackIcon,
	ChevronRightIcon,
	ChoiceRow,
	CloseIcon,
	ComputerIcon,
	ErrorLine,
	KeyIcon,
	LogoutIcon,
	PersonIcon,
	RowHeading,
	RowList,
	RowNote,
	RowSheet,
	SettingsIcon,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useMessageText,
	useNarrowViewport,
	usePerson,
	useRegistry,
	ValueRow,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import {
	CommandScopeProvider,
	type ModalRouteProps,
	useModalRouteHref,
	useOverlayCommandScope,
} from "@earendil-works/p4/v1/web/kit";
import { type PreferenceView, PreferenceViews } from "@earendil-works/p4/v1/web/preferences";
import { pageSignIn } from "@earendil-works/p4/v1/web/sign-in";
import { type ComponentType, type ReactNode, useId, useMemo, useRef, useState } from "react";
import { MeModalRoute, type MeRoute, type MeSection, meRoute, PersonInitial } from "./contract.web.ts";
import styles from "./me-modal-route.module.css";
import { messages } from "./messages.ts";
import { signingOut } from "./sign-out.ts";
import touch from "./top-bar.module.css";
import { ViewBoundary } from "./view-boundary.tsx";

/**
 * A section as the modal route lists it: the section, its segment (its key in lists and test hooks), its title and
 * icon.
 */
type Listed = {
	readonly section: MeSection;
	readonly key: string;
	readonly title: string;
	readonly Icon: ComponentType;
};

/** A group of sections, under its small heading. */
type Group = { readonly heading: string; readonly sections: readonly Listed[] };

/** The modal route's start: a phone's list of sections, a desktop's first section. */
const START: MeRoute = { kind: "start" };

/** The person's own modal route at its piece (see the file's head); `close` its every way out. */
export function MeModalRoutePart({ route, close }: ModalRouteProps<MeRoute>) {
	const narrow = useNarrowViewport();
	const groups = useGroups();
	const signOut = useAction();
	const asked = route.value;
	// On a desktop the start shows the first section.
	const chosen = asked.kind === "start" ? (narrow ? undefined : groups[0]!.sections[0]) : listedOf(groups, asked);
	return narrow ? (
		<PhoneMe chosen={chosen} close={close} groups={groups} route={route} signOut={signOut} />
	) : (
		<DesktopMe chosen={chosen} close={close} groups={groups} signOut={signOut} />
	);
}

/** The groups of sections, in the order the modal route shows them. */
function useGroups(): readonly Group[] {
	const { t } = useMessages(messages);
	return useMemo(
		() => [
			{ heading: t("you"), sections: [listed({ kind: "profile" }, t("profile"), PersonIcon)] },
			{ heading: t("yourPreferences"), sections: [listed({ kind: "preferences" }, t("preferences"), SettingsIcon)] },
			{ heading: t("signInsAndSecurity"), sections: [listed({ kind: "sign-ins" }, t("signIns"), KeyIcon)] },
		],
		[t],
	);
}

/** Section `section` as the modal route lists it, titled `title`, marked by `Icon`. */
function listed(section: MeSection, title: string, Icon: ComponentType): Listed {
	return { section, key: keyOf(section), title, Icon };
}

/** Section `section`'s segment: a section's piece is that one segment (`meRoute`). */
function keyOf(section: MeSection): string {
	return meRoute.format(section)[0]!;
}

/** The listed section `section` names (every section is listed). */
function listedOf(groups: readonly Group[], section: MeSection): Listed | undefined {
	const key = keyOf(section);
	return groups.flatMap((group) => group.sections).find((each) => each.key === key);
}

/**
 * Calls `close` for a change to closed: the modal route shows while the address names it, and every way out is `close`.
 */
function closed(open: boolean, close: () => void): void {
	if (!open) close();
}

/**
 * What both forms take: the groups of sections, the one shown (`undefined`: a phone's list), the action Sign out runs
 * through, the modal route's close.
 */
type FormProps = {
	readonly groups: readonly Group[];
	readonly chosen: Listed | undefined;
	readonly signOut: Action;
	readonly close: () => void;
};

/** A frame's title part: Elanor's modal's or drawer's. */
type FrameTitle = ComponentType<{ readonly className?: string; readonly children: ReactNode }>;

/** The modal route's head, one line: the person's initial and their name as the frame's title (`Title`). */
function Head({ Title }: { readonly Title: FrameTitle }) {
	const me = useMe();
	if (me?.kind !== "person") return null;
	return (
		<div className={styles.head}>
			<PersonInitial name={me.name} />
			<Title className={styles.name}>{me.name}</Title>
		</div>
	);
}

/**
 * A desktop's form: a modal, the head, the groups in a side navigation and Sign out at its foot, the chosen section
 * beside them under its heading and the close button; the chosen section's link takes the focus as it opens.
 */
function DesktopMe({ groups, chosen, signOut, close }: FormProps) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const heading = useId();
	// The chosen section's link: the focus goes there as the modal opens (also after a reload on a section).
	const active = useRef<HTMLAnchorElement>(null);
	// The modal is a modal command scope on its popup, as a sheet's frame: a press inside never reaches the page under it.
	const scope = useOverlayCommandScope();
	return (
		<Modal.Root onOpenChange={(open) => closed(open, close)} open>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup className={styles.modal} data-me="modal" initialFocus={active} ref={scope.ref}>
						<CommandScopeProvider scope={scope}>
							<div className={styles.nav}>
								<Head Title={Modal.Title} />
								<SideNavigation.Root aria-label={t("me")}>
									{groups.map((group) => (
										<SideNavigation.Group key={group.heading}>
											<SideNavigation.GroupLabel>{group.heading}</SideNavigation.GroupLabel>
											<SideNavigation.List>
												{group.sections.map(({ section, key, title, Icon }) => (
													<SideNavigation.Item key={key}>
														<SideNavigation.Link
															active={key === chosen?.key}
															data-me-section={key}
															href={href(MeModalRoute, meRoute.format(section))}
															iconStart={<Icon />}
															ref={key === chosen?.key ? active : undefined}
														>
															{title}
														</SideNavigation.Link>
													</SideNavigation.Item>
												))}
											</SideNavigation.List>
										</SideNavigation.Group>
									))}
								</SideNavigation.Root>
								<div className={styles.navFoot}>
									<Button
										className={styles.signOut}
										data-me-sign-out=""
										disabled={signOut.pending}
										hierarchy="tertiary"
										iconStart={<LogoutIcon />}
										onClick={() => signOut.run(signingOut)}
										semantic="neutral"
									>
										{t("signOut")}
									</Button>
									<ErrorLine text={signOut.error} />
								</div>
							</div>
							{/* A section of its own scroll, at its top when another is chosen. */}
							<div className={styles.pane} key={chosen?.key ?? ""}>
								<div className={styles.paneHead}>
									{chosen === undefined ? null : (
										<Heading className={styles.sectionTitle} id={heading} level={3}>
											{chosen.title}
										</Heading>
									)}
									<Modal.Close
										render={<IconButton aria-label={t("close")} data-me-close="" density="default" />}
									>
										<CloseIcon />
									</Modal.Close>
								</div>
								{chosen === undefined ? null : (
									<section aria-labelledby={heading} className={styles.paneBody} data-me-shown={chosen.key}>
										<Body section={chosen.section} />
									</section>
								)}
							</div>
						</CommandScopeProvider>
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/**
 * A phone's form: a sheet at the window's height in pages. Its bar: Back at its start on a section's page (in place,
 * to the list), the section's title in its middle, the close button at its end on every page, both a touch target of
 * 48 px. The list's page: the head, the groups as rows, Sign out below them; a page comes in from the side it goes to.
 */
function PhoneMe({ groups, chosen, signOut, close, route }: FormProps & { readonly route: ViewRoute<MeRoute> }) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const depth = chosen === undefined ? 0 : 1;
	// Which way the page shown came: deeper (from the end), back (from under), or not moving (the sheet opened).
	const [motion, setMotion] = useState<{ readonly depth: number; readonly way: "on" | "back" | "still" }>({
		depth,
		way: "still",
	});
	if (motion.depth !== depth) setMotion({ depth, way: depth > motion.depth ? "on" : "back" });
	const scope = useOverlayCommandScope();
	return (
		<Drawer.Root onOpenChange={(open) => closed(open, close)} open>
			<Drawer.Portal>
				<Drawer.Backdrop />
				<Drawer.Viewport>
					<Drawer.Popup className={styles.sheet} data-me="sheet" ref={scope.ref}>
						<CommandScopeProvider scope={scope}>
							<div className={styles.sheetBar}>
								{chosen === undefined ? null : (
									<IconButton
										aria-label={t("back")}
										className={`${touch.touch} ${styles.back}`}
										data-me-back=""
										onClick={() => route.replace(START)}
									>
										<ArrowBackIcon />
									</IconButton>
								)}
								{chosen === undefined ? null : (
									<Drawer.Title className={styles.sheetTitle}>{chosen.title}</Drawer.Title>
								)}
								<Drawer.Close
									render={
										<IconButton
											aria-label={t("close")}
											className={`${touch.touch} ${styles.sheetClose}`}
											data-me-close=""
										/>
									}
								>
									<CloseIcon />
								</Drawer.Close>
							</div>
							<div
								className={styles.page}
								data-motion={motion.way}
								data-me-shown={chosen?.key ?? ""}
								key={chosen?.key ?? ""}
							>
								{chosen === undefined ? (
									<div className={styles.groups}>
										<Head Title={Drawer.Title} />
										{groups.map((group) => (
											<section className={styles.group} key={group.heading}>
												<RowHeading>{group.heading}</RowHeading>
												<RowList data={{ "data-me-sections": "" }}>
													{group.sections.map(({ section, key, title, Icon }) => (
														<ChoiceRow
															data={{ "data-me-section": key }}
															end={<ChevronRightIcon />}
															href={href(MeModalRoute, meRoute.format(section))}
															Icon={Icon}
															key={key}
															name={title}
														/>
													))}
												</RowList>
											</section>
										))}
										<RowList>
											<ActionRow
												data={{ "data-me-sign-out": "" }}
												disabled={signOut.pending}
												Icon={LogoutIcon}
												label={t("signOut")}
												onChoose={() => signOut.run(signingOut)}
												plain
											/>
										</RowList>
										<ErrorLine text={signOut.error} />
									</div>
								) : (
									<Body section={chosen.section} />
								)}
							</div>
						</CommandScopeProvider>
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

/** What section `section` draws. */
function Body({ section }: { readonly section: MeSection }) {
	switch (section.kind) {
		case "profile":
			return <Profile />;
		case "preferences":
			return <Preferences />;
		case "sign-ins":
			return <SignIns />;
	}
}

/** What the profile's hold reads: the person's info and groups (the first answer carries them). */
const PROFILE = ["info", "groups"] as const;

/**
 * The person's profile as rows: their name (pressed, renamed in a sheet of its own), their role (owner or person) and
 * their groups.
 */
function Profile() {
	const { t } = useMessages(messages);
	const me = useMe();
	const hold = usePerson(me?.kind === "person" ? me.person : undefined, PROFILE);
	// Whether the rename's sheet is open.
	const [renaming, setRenaming] = useState(false);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const rename = held?.can.rename;
	const rows = held?.data.groups.rows;
	// Each group's name once (by the group): a person may be in one group more than one way.
	const groups = useMemo(
		() => (rows === undefined ? undefined : [...new Map(rows.map((row) => [row.group, row.name])).values()]),
		[rows],
	);
	if (me?.kind !== "person") return null;
	const name = held?.data.info.name ?? me.name;
	return (
		<div className={styles.body} data-me-profile="">
			<ErrorLine text={hold.kind === "failed" ? hold.error : undefined} />
			<RowList>
				<ValueRow
					data={{ "data-me-name": "" }}
					label={t("name")}
					onChoose={rename === undefined ? undefined : () => setRenaming(true)}
					value={name}
				/>
				<ValueRow data={{ "data-me-role": "" }} label={t("role")} value={me.owner ? t("owner") : t("member")} />
				<ValueRow
					data={{ "data-me-groups": "" }}
					label={t("groups")}
					value={groups === undefined ? "" : groups.length === 0 ? t("noGroups") : groups.join(", ")}
				/>
			</RowList>
			{renaming && rename !== undefined ? (
				<RowSheet
					data={{ "data-me-rename": "" }}
					Icon={PersonIcon}
					line={null}
					onClose={() => setRenaming(false)}
					onRename={(next, ctx) => rename.renamePerson({ name: next }, ctx)}
					rename="only"
					title={name}
				>
					{() => null}
				</RowSheet>
			) : null}
		</div>
	);
}

/** A group of the preferences' rows: its heading (`undefined`: the rows of no group, last) and its rows. */
type PreferenceGroup = { readonly heading: string | undefined; readonly views: readonly PreferenceView[] };

/** Every preference's row (`PreferenceViews`), under its group's heading, the groups in the order they first come. */
function Preferences() {
	const views = useRegistry(PreferenceViews);
	const text = useMessageText();
	const groups = useMemo(() => preferenceGroups(views ?? [], text), [views, text]);
	return (
		<div className={styles.body} data-preferences="">
			{groups.map((group) => (
				<section className={styles.group} data-preference-group={group.heading ?? ""} key={group.heading ?? ""}>
					{group.heading === undefined ? null : <RowHeading>{group.heading}</RowHeading>}
					{group.views.map((view) => (
						<PreferenceRow key={view.preference.name} view={view} />
					))}
				</section>
			))}
		</div>
	);
}

/**
 * `views` by group: one group per heading as it reads (`text`), so two plugins naming one group share it, in the order
 * the groups first come; the rows of no group last, under no heading.
 */
function preferenceGroups(
	views: readonly PreferenceView[],
	text: (message: MessageData) => string,
): readonly PreferenceGroup[] {
	const grouped = new Map<string, PreferenceView[]>();
	const rest: PreferenceView[] = [];
	for (const view of views) {
		if (view.group === undefined) {
			rest.push(view);
			continue;
		}
		const heading = text(view.group);
		const listed = grouped.get(heading);
		if (listed === undefined) grouped.set(heading, [view]);
		else listed.push(view);
	}
	const groups = [...grouped].map(([heading, listed]) => ({ heading, views: listed }));
	return rest.length === 0 ? groups : [...groups, { heading: undefined, views: rest }];
}

/** A preference's rows, in a boundary of their own: a failing one leaves the rest of the modal route. */
function PreferenceRow({ view }: { readonly view: PreferenceView }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const { component: Row } = view;
	return (
		<ViewBoundary code={[Row]} details={t("details")} title={t("stopped")} what="a preference's row">
			<Row
				description={view.description === undefined ? undefined : text(view.description)}
				label={text(view.title)}
			/>
		</ViewBoundary>
	);
}

/** The sign-ins' hold reads their list: the first answer carries it. */
const LIST = ["list"] as const;

/** The person's sign-ins, the latest used first; a row opens its sheet. */
function SignIns() {
	const { t } = useMessages(messages);
	const hold = useHeld(MySignIns, {}, LIST);
	const mine = hold.kind === "ready" ? hold.held : undefined;
	const list = mine?.data.list;
	// This page's own sign-in, by the token it started with: the object is the person's, held by all their devices.
	const [own] = useState(pageSignIn);
	// The sign-in whose sheet is open.
	const [open, setOpen] = useState<MySignIn["signIn"] | undefined>(undefined);
	const action = useAction(mine);
	const shown = list?.rows.find((row) => row.signIn === open);
	return (
		<div className={styles.body} data-sign-ins="">
			<RowNote>{t("signInsHint")}</RowNote>
			<ErrorLine text={action.error} />
			{/* The sign-ins can't be held: why, not an empty list. */}
			<ErrorLine text={hold.kind === "failed" ? hold.error : undefined} />
			{list === undefined || mine === undefined ? null : (
				<RowList data={{ "data-sign-in-list": "" }}>
					{list.rows.map((row) => (
						<SignInRow key={row.signIn} onChoose={() => setOpen(row.signIn)} own={row.signIn === own} row={row} />
					))}
					{list.moreAfter ? (
						<ActionRow
							data={{ "data-sign-ins-more": "" }}
							disabled={action.pending}
							label={t("more")}
							onChoose={() => action.run((ctx) => mine.plain.more(ctx))}
						/>
					) : null}
				</RowList>
			)}
			{shown === undefined || mine === undefined ? null : (
				<SignInSheet
					onClose={() => setOpen(undefined)}
					onEnd={(ctx) => mine.plain.revoke({ signIn: shown.signIn }, ctx)}
					own={shown.signIn === own}
					row={shown}
				/>
			)}
		</div>
	);
}

/** A sign-in's row: its label, at its end "This browser" for this page's own, else when it was last used. */
function SignInRow({
	row,
	own,
	onChoose,
}: {
	readonly row: MySignIn;
	readonly own: boolean;
	readonly onChoose: () => void;
}) {
	const { t } = useMessages(messages);
	return (
		<ValueRow
			data={own ? { "data-sign-in": row.signIn, "data-this-browser": "" } : { "data-sign-in": row.signIn }}
			Icon={ComputerIcon}
			label={row.label === "" ? t("aBrowser") : row.label}
			onChoose={onChoose}
			value={own ? t("thisBrowser") : t("whenShort", row.lastUsedAt)}
		/>
	);
}

/**
 * A sign-in's sheet: how and when, then Sign out (this browser's: neutral, as everywhere) or End (another's: the danger
 * colour, it takes a device's sign-in away), a refusal under them.
 */
function SignInSheet({
	row,
	own,
	onEnd,
	onClose,
}: {
	readonly row: MySignIn;
	readonly own: boolean;
	readonly onEnd: (ctx: Context) => Promise<boolean>;
	readonly onClose: () => void;
}) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const action = useAction();
	return (
		<RowSheet
			data={{ "data-sign-in-sheet": row.signIn }}
			Icon={ComputerIcon}
			line={own ? t("thisBrowser") : row.via === undefined ? null : text(row.via)}
			onClose={onClose}
			title={row.label === "" ? t("aBrowser") : row.label}
		>
			{({ close }) => (
				<>
					<RowList>
						{row.via === undefined ? null : <ValueRow label={t("via")} value={text(row.via)} />}
						<ValueRow label={t("sinceLabel")} value={t("when", row.createdAt)} />
						<ValueRow label={t("lastUsedLabel")} value={t("when", row.lastUsedAt)} />
						{own ? (
							<ActionRow
								data={{ "data-sign-in-out": "" }}
								disabled={action.pending}
								Icon={LogoutIcon}
								label={t("signOut")}
								onChoose={() => action.run(signingOut)}
								plain
							/>
						) : (
							<ActionRow
								danger
								data={{ "data-sign-in-end": row.signIn }}
								disabled={action.pending}
								Icon={LogoutIcon}
								label={t("end")}
								onChoose={() =>
									action.run(async (ctx) => {
										await onEnd(ctx);
										close();
									})
								}
							/>
						)}
					</RowList>
					<ErrorLine text={action.error} />
				</>
			)}
		</RowSheet>
	);
}
