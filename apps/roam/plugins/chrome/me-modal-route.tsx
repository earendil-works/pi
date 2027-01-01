// The person's own modal route (target §10, §21 "Modal routes"): their profile, their preferences, the sections plugins
// add to those (the keys editor's Keyboard shortcuts) and their sign-ins, over whatever page shows, and Sign out; only
// they see it. The account opens it. Its head is the person on one line (their initial, their name, the dialog's title;
// their role is the profile's); its sections are listed in groups under small headings: You (Profile), Your preferences
// (Preferences, then each plugin's section: `PreferenceSections`), Sign-ins and security (Add to home screen
// or Open Pi as an app, where the device's browser has the page; Sign in another device; Sign-ins), then Sign out. On a desktop a modal of one size whatever its section: the head, the groups in a side
// navigation and Sign out at its foot, the chosen section beside them under its heading and the close button, the
// section's link focused as it opens. On a phone a sheet at the window's height, in pages: the head, the groups as rows
// and Sign out below them, then a section with Back to them. A failed Sign out shows under it, kept while the modal
// route shows: the page stays signed in and Sign out stays offered. Where the page's host keeps its sign-in
// (`useSignOutOffered`) neither form has Sign out. The section is the modal route's piece of the address (a plugin's
// section followed by its own segments), chosen in place (the modal route is one history entry) at both widths, so a
// reload, a copied link and a change of width keep it; a change of width swaps the modal for the sheet, and what a
// section drew (an open sheet, its scroll) goes with it. A plugin's section no plugin offers (any more) is "Not
// available" there.

import { Button, Drawer, Heading, IconButton, Modal, SideNavigation } from "@earendil-works/elanor-react";
import {
	type Action,
	ActionRow,
	AddToHomeScreenIcon,
	ArrowBackIcon,
	ChevronRightIcon,
	ChoiceRow,
	CloseIcon,
	ComputerIcon,
	ErrorLine,
	KeyIcon,
	LinkIcon,
	LogoutIcon,
	NotAvailable,
	type OnPiece,
	PersonIcon,
	RowHeading,
	RowList,
	SettingsIcon,
	useAction,
	useMe,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useRegistry,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandScopeProvider,
	type ModalRouteProps,
	useModalRouteHref,
	useOverlayCommandScope,
} from "@earendil-works/pi-roam/v1/web/kit";
import { type PreferenceSection, PreferenceSections } from "@earendil-works/pi-roam/v1/web/preferences";
import {
	type ComponentType,
	type ReactNode,
	type RefObject,
	useCallback,
	useId,
	useMemo,
	useRef,
	useState,
} from "react";
import {
	MeModalRoute,
	type MeRoute,
	type MeSection,
	meRoute,
	PersonInitial,
	ThisDeviceSection,
} from "./contract.web.ts";
import { AnotherDevice } from "./me-another-device.tsx";
import styles from "./me-modal-route.module.css";
import { Preferences } from "./me-preferences.tsx";
import { Profile } from "./me-profile.tsx";
import { SignIns } from "./me-sign-ins.tsx";
import { ThisDevice } from "./me-this-device.tsx";
import { messages } from "./messages.ts";
import { signingOut, useSignOutOffered } from "./sign-out.ts";
import { type DeviceWay, isPhoneWay, useDeviceWay } from "./this-device.ts";
import touch from "./top-bar.module.css";
import { ViewBoundary } from "./view-boundary.tsx";

/**
 * A section as the modal route lists it: one of its own (by its kind) or a plugin's (its registration), its segment
 * (its key in lists and test hooks), its title and icon.
 */
type Listed = (
	| { readonly kind: "profile" | "preferences" | "another-device" | "sign-ins" }
	| { readonly kind: "this-device"; readonly way: DeviceWay }
	| { readonly kind: "section"; readonly entry: PreferenceSection }
) & { readonly key: string; readonly title: string; readonly Icon: ComponentType };

/** A group of sections, under its small heading. */
type Group = { readonly heading: string; readonly sections: readonly Listed[] };

/**
 * What the modal route shows for its piece: a phone's list of sections, a section, or a plugin's section the page
 * doesn't know: not yet (the sections still loading) or not at all.
 */
type Shown =
	| { readonly kind: "list" }
	| { readonly kind: "section"; readonly listed: Listed }
	| { readonly kind: "waiting" }
	| { readonly kind: "unknown" };

/** The modal route's start: a phone's list of sections, a desktop's first section. */
const START: MeRoute = { kind: "start" };

/** The person's own modal route at its piece (see the file's head); `close` its every way out. */
export function MeModalRoutePart({ route, close }: ModalRouteProps<MeRoute>) {
	const narrow = useNarrowViewport();
	const sections = useRegistry(PreferenceSections);
	const groups = useGroups(sections);
	const action = useAction();
	const signOut = useSignOutOffered() ? action : undefined;
	const shown = shownOf(route.value, groups, sections !== undefined, narrow);
	return narrow ? (
		<PhoneMe close={close} groups={groups} route={route} shown={shown} signOut={signOut} />
	) : (
		<DesktopMe close={close} groups={groups} route={route} shown={shown} signOut={signOut} />
	);
}

/** The groups of sections, in the order the modal route shows them; `sections` the plugins' (none while they load). */
function useGroups(sections: readonly PreferenceSection[] | undefined): readonly Group[] {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const way = useDeviceWay();
	return useMemo(
		() => [
			{ heading: t("you"), sections: [{ kind: "profile", key: "profile", title: t("profile"), Icon: PersonIcon }] },
			{
				heading: t("yourPreferences"),
				sections: [
					{ kind: "preferences", key: "preferences", title: t("preferences"), Icon: SettingsIcon },
					...(sections ?? []).map(
						(entry): Listed => ({
							kind: "section",
							entry,
							key: entry.name,
							title: text(entry.title),
							Icon: entry.icon,
						}),
					),
				],
			},
			{
				heading: t("signInsAndSecurity"),
				sections: [
					...(way === undefined
						? []
						: [
								{
									kind: "this-device",
									way,
									key: ThisDeviceSection.name,
									...(isPhoneWay(way)
										? { title: t("toHomeScreen"), Icon: AddToHomeScreenIcon }
										: { title: t("asApp"), Icon: ComputerIcon }),
								} as const,
							]),
					{ kind: "another-device", key: "another-device", title: t("anotherDevice"), Icon: LinkIcon },
					{ kind: "sign-ins", key: "sign-ins", title: t("signIns"), Icon: KeyIcon },
				],
			},
		],
		[t, text, sections, way],
	);
}

/** What the modal route shows for `asked` (see `Shown`): on a desktop its start is the first section. */
function shownOf(asked: MeRoute, groups: readonly Group[], known: boolean, narrow: boolean): Shown {
	if (asked.kind === "start") return narrow ? LIST : { kind: "section", listed: groups[0]!.sections[0]! };
	const key = meRoute.format(asked)[0];
	const listed = groups.flatMap((group) => group.sections).find((each) => each.key === key);
	if (listed !== undefined) return { kind: "section", listed };
	return known ? UNKNOWN : WAITING;
}

const LIST = { kind: "list" } as const;

const UNKNOWN = { kind: "unknown" } as const;

const WAITING = { kind: "waiting" } as const;

/** Section `listed`'s place in the modal route's piece. */
function sectionOf(listed: Listed): MeSection {
	switch (listed.kind) {
		case "section":
			return { kind: "section", name: listed.entry.name };
		case "this-device":
			return ThisDeviceSection;
		default:
			return { kind: listed.kind };
	}
}

/**
 * Calls `close` for a change to closed: the modal route shows while the address names it, and every way out is `close`.
 */
function closed(open: boolean, close: () => void): void {
	if (!open) close();
}

/**
 * What both forms take: the groups of sections, what shows, the action Sign out runs through (none: no Sign out, the
 * page's host keeps its sign-in), the modal route's close and its route (a plugin's section's own segments and their
 * changes).
 */
type FormProps = {
	readonly groups: readonly Group[];
	readonly shown: Shown;
	readonly signOut: Action | undefined;
	readonly close: () => void;
	readonly route: ViewRoute<MeRoute>;
};

/** A frame's title part: Elanor's modal's or drawer's. */
type FrameTitle = ComponentType<{ readonly className?: string; readonly children: ReactNode }>;

/**
 * The modal route's head, one line: the person's initial and their name as the frame's title (`Title`). Opened with the
 * page, it has its line before the person is known: what is below would move down under a press.
 */
function Head({ Title }: { readonly Title: FrameTitle }) {
	const me = useMe();
	if (me?.kind !== "person") return <div className={styles.head} />;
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
function DesktopMe({ groups, shown, signOut, close, route }: FormProps) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const heading = useId();
	const chosen = shown.kind === "section" ? shown.listed : undefined;
	// The chosen section's link: the focus goes there as the modal opens (also after a reload on a section).
	const active = useRef<HTMLAnchorElement>(null);
	const title = useRef<HTMLHeadingElement>(null);
	// The modal is a modal command scope on its popup, as a sheet's frame: a press inside never reaches the page under it.
	const scope = useOverlayCommandScope();
	return (
		<Modal.Root onOpenChange={(open) => closed(open, close)} open>
			<Modal.Portal>
				<Modal.Backdrop variant="blur" />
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
												{group.sections.map((listed) => (
													<SideNavigation.Item key={listed.key}>
														<SideNavigation.Link
															active={listed.key === chosen?.key}
															data-me-section={listed.key}
															href={href(MeModalRoute, meRoute.format(sectionOf(listed)))}
															iconStart={<listed.Icon />}
															ref={listed.key === chosen?.key ? active : undefined}
														>
															{listed.title}
														</SideNavigation.Link>
													</SideNavigation.Item>
												))}
											</SideNavigation.List>
										</SideNavigation.Group>
									))}
								</SideNavigation.Root>
								{signOut === undefined ? null : (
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
								)}
							</div>
							{/* A section of its own scroll, at its top when another is chosen. */}
							<div className={styles.pane} key={chosen?.key ?? shown.kind}>
								<div className={styles.paneHead}>
									{chosen === undefined ? null : (
										<Heading className={styles.sectionTitle} id={heading} level={3} ref={title} tabIndex={-1}>
											{chosen.title}
										</Heading>
									)}
									<Modal.Close
										render={<IconButton aria-label={t("close")} data-me-close="" density="default" />}
									>
										<CloseIcon />
									</Modal.Close>
								</div>
								{chosen === undefined ? (
									<div className={styles.paneBody} data-me-shown={shown.kind}>
										<Missing shown={shown} />
									</div>
								) : (
									<section aria-labelledby={heading} className={styles.paneBody} data-me-shown={chosen.key}>
										<Body heading={title} listed={chosen} route={route} />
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
 * to the list, or out of the sheet from the list), and the section's title in its middle. The list's page: the head,
 * the groups as rows, Sign out below them; a page comes in from the side it goes to.
 */
function PhoneMe({ groups, shown, signOut, close, route }: FormProps) {
	const { t } = useMessages(messages);
	const href = useModalRouteHref();
	const chosen = shown.kind === "section" ? shown.listed : undefined;
	const depth = shown.kind === "list" ? 0 : 1;
	// Which way the page shown came: deeper (from the end), back (from under), or not moving (the sheet opened).
	const [motion, setMotion] = useState<{ readonly depth: number; readonly way: "on" | "back" | "still" }>({
		depth,
		way: "still",
	});
	if (motion.depth !== depth) setMotion({ depth, way: depth > motion.depth ? "on" : "back" });
	const scope = useOverlayCommandScope();
	const title = useRef<HTMLHeadingElement>(null);
	return (
		<Drawer.Root onOpenChange={(open) => closed(open, close)} open>
			<Drawer.Portal>
				<Drawer.Backdrop />
				<Drawer.Viewport>
					<Drawer.Popup className={styles.sheet} data-me="sheet" ref={scope.ref}>
						<CommandScopeProvider scope={scope}>
							<div className={styles.sheetBar}>
								{shown.kind === "list" ? (
									<Drawer.Close
										render={
											<IconButton
												aria-label={t("close")}
												className={`${touch.touch} ${styles.back}`}
												data-me-close=""
											/>
										}
									>
										<ArrowBackIcon />
									</Drawer.Close>
								) : (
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
									<Drawer.Title className={styles.sheetTitle} ref={title} tabIndex={-1}>
										{chosen.title}
									</Drawer.Title>
								)}
							</div>
							<div
								className={styles.page}
								data-me-shown={chosen?.key ?? (shown.kind === "list" ? "" : shown.kind)}
								data-motion={motion.way}
								key={chosen?.key ?? shown.kind}
							>
								{shown.kind === "list" ? (
									<div className={styles.groups}>
										<Head Title={Drawer.Title} />
										{groups.map((group) => (
											<section className={styles.group} key={group.heading}>
												<RowHeading>{group.heading}</RowHeading>
												<RowList data={{ "data-me-sections": "" }}>
													{group.sections.map((listed) => (
														<ChoiceRow
															data={{ "data-me-section": listed.key }}
															end={<ChevronRightIcon />}
															href={href(MeModalRoute, meRoute.format(sectionOf(listed)))}
															Icon={listed.Icon}
															key={listed.key}
															name={listed.title}
														/>
													))}
												</RowList>
											</section>
										))}
										{signOut === undefined ? null : (
											<div className={styles.phoneSignOut}>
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
										)}
									</div>
								) : chosen === undefined ? (
									<Missing shown={shown} />
								) : (
									<Body heading={title} listed={chosen} route={route} />
								)}
							</div>
						</CommandScopeProvider>
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

/** A plugin's section the page doesn't know: nothing while the sections load, then "Not available". */
function Missing({ shown }: { readonly shown: Shown }) {
	return shown.kind === "unknown" ? <NotAvailable /> : null;
}

/**
 * What section `listed` draws; a plugin's, at its own segments of `route`. `heading` is the section's heading, where
 * the focus goes when what had it went with the section's change (a sign-in signed out, no row after it).
 */
function Body({
	listed,
	route,
	heading,
}: {
	readonly listed: Listed;
	readonly route: ViewRoute<MeRoute>;
	readonly heading: RefObject<HTMLHeadingElement | null>;
}) {
	switch (listed.kind) {
		case "profile":
			return <Profile />;
		case "preferences":
			return <Preferences />;
		case "this-device":
			return <ThisDevice heading={heading} way={listed.way} />;
		case "another-device":
			return <AnotherDevice />;
		case "sign-ins":
			return <SignIns heading={heading} />;
		case "section":
			return <PluginSection entry={listed.entry} route={route} />;
	}
}

/**
 * A plugin's section, in a boundary of its own (a failing one leaves the modal route), given its own segments after its
 * name and their changes, in place.
 */
function PluginSection({ entry, route }: { readonly entry: PreferenceSection; readonly route: ViewRoute<MeRoute> }) {
	const { t } = useMessages(messages);
	const { name, component: Section } = entry;
	const onPiece = useCallback<OnPiece>((piece) => route.replace({ kind: "section", name }, piece), [route, name]);
	return (
		<ViewBoundary
			code={[Section]}
			details={t("details")}
			title={t("stopped")}
			what="a section of the person's settings"
		>
			<Section onPiece={onPiece} piece={route.inner} />
		</ViewBoundary>
	);
}
