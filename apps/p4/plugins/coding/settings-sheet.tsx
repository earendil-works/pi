// The coding app's default `SettingsSheet` (target §20, "The settings sheet"): one level's settings over the model, a
// piece of the app's address (`~settings`, `~settings/<section>`), never a `useSheet` sheet, so a phone's section is a
// Back step of its own and the sheet survives a reload and a copied link.
// - Desktop (from 48rem): Elanor's `Modal` over the app (its focus drawn behind), the entries on the left (the
//   registry's sections, then This place's Other things here, From above and People, then You), the shown one on the
//   right (the first when the address names none). A pick replaces the address (Back closes the sheet whichever section
//   shows); ✕, Escape and the backdrop replace it with the main piece.
// - Phone: full screen (a full-screen `Drawer`): the list, each entry its title, its summary and ›, 48 px; a pick
//   pushes its section, full screen, with ‹ (replacing the address with the list) and ✕ (the main piece); Back returns
//   to the list, Back again closes; Android's back gesture and Escape are that Back too (the drawer's close watcher
//   takes the gesture from the browser: it goes back in history here, never the ✕'s replace). A phone's section address
//   on a desktop shows that section in the modal. "All settings", the base's Settings face of the level (outside the
//   app), stays at the foot.

import { Button, Drawer, Heading, IconButton, Modal, Stack, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	ChevronLeftIcon,
	ChevronRightIcon,
	ChoiceList,
	ChoiceRow,
	CloseIcon,
	FromLabel,
	PersonName,
	Share,
	useMessages,
	useMessageText,
	useNarrowViewport,
	useViewHost,
} from "@earendil-works/p4/v1/web";
import type { ComponentType, ReactElement, ReactNode } from "react";
import { SettingsSectionView } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./settings.module.css";
import {
	FROM_ABOVE_SECTION,
	OTHER_SECTION,
	PEOPLE_SECTION,
	type SettingsModel,
	type SheetEntry,
	type Summary,
	YOU_SECTION,
} from "./settings-model.ts";
import { FromAboveView, OtherHereView } from "./settings-parts.tsx";

/** The settings sheet over `model` (see the file's head). */
export function SettingsSheetImpl({ model }: { readonly model: SettingsModel }) {
	const narrow = useNarrowViewport();
	return narrow ? <PhoneSheet model={model} /> : <DesktopSheet model={model} />;
}

/** The desktop's modal: the entries beside the shown section. */
function DesktopSheet({ model }: { readonly model: SettingsModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const shown = model.shown ?? model.entries[0]?.id;
	// The level's name once in; "Settings" meanwhile, never a title starting with " · ".
	const sheetTitle = model.name === undefined ? t("settings") : t("sheetTitle", model.name);
	return (
		<Modal.Root onOpenChange={(open) => (open ? undefined : model.close())} open>
			<Modal.Portal>
				<Modal.Backdrop />
				<Modal.Viewport>
					<Modal.Popup
						className={styles.modal}
						data-coding-settings={model.level}
						data-coding-settings-form="desktop"
					>
						<Head Close={Modal.Close} Title={Modal.Title} title={sheetTitle} />
						{model.denied ? (
							<Denied />
						) : (
							<div className={styles.columns}>
								<nav aria-label={t("settings")} className={styles.nav}>
									<Entries
										model={model}
										render={(entry) => (
											<Button
												aria-current={entry.id === shown ? "page" : undefined}
												className={styles.navItem}
												data-coding-settings-entry={entry.id}
												hierarchy={entry.id === shown ? "secondary" : "tertiary"}
												key={entry.id}
												onClick={() => model.open(entry.id, "replace")}
											>
												{text(entry.title)}
											</Button>
										)}
									/>
								</nav>
								<div className={styles.shown}>
									{shown === undefined ? null : <Shown id={shown} model={model} />}
								</div>
							</div>
						)}
						<AllSettings model={model} />
					</Modal.Popup>
				</Modal.Viewport>
			</Modal.Portal>
		</Modal.Root>
	);
}

/** The phone's full screen: the list, or one section with ‹. */
function PhoneSheet({ model }: { readonly model: SettingsModel }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const entry = model.entries.find((one) => one.id === model.shown);
	const sheetTitle = model.name === undefined ? t("settings") : t("sheetTitle", model.name);
	return (
		<Drawer.Root
			onOpenChange={(open, details) => {
				if (open) return;
				// ✕ closes the sheet; anything else dismissing the drawer is the browser's Back: Android's back gesture reaches
				// the drawer's close watcher, not the history, and Escape goes the same way.
				if (details.reason === "close-press") model.close();
				else history.back();
			}}
			open
		>
			<Drawer.Portal>
				<Drawer.Backdrop />
				<Drawer.Viewport>
					<Drawer.Popup
						className={styles.drawer}
						data-coding-settings={model.level}
						data-coding-settings-form="phone"
					>
						{entry === undefined ? (
							<>
								<Head Close={Drawer.Close} Title={Drawer.Title} title={sheetTitle} />
								<div className={styles.body}>
									{model.denied ? (
										<Denied />
									) : (
										<Entries
											list
											model={model}
											render={(one) => (
												<ChoiceRow
													data={{ "data-coding-settings-entry": one.id }}
													end={
														<>
															<SummaryLine summary={one.summary} workspace={model.level} />
															<ChevronRightIcon />
														</>
													}
													Icon={undefined}
													key={one.id}
													name={text(one.title)}
													onChoose={() => model.open(one.id, "push")}
												/>
											)}
										/>
									)}
									<AllSettings model={model} />
								</div>
							</>
						) : (
							<>
								<Head
									Close={Drawer.Close}
									Title={Drawer.Title}
									back={
										<IconButton
											aria-label={t("back")}
											className={styles.touch}
											data-coding-settings-back=""
											hierarchy="tertiary"
											onClick={() => model.open(undefined, "replace")}
										>
											<ChevronLeftIcon />
										</IconButton>
									}
									// The section draws its own title: the head names the place.
									title={sheetTitle}
								/>
								<div className={styles.body}>
									<Shown id={entry.id} model={model} />
								</div>
							</>
						)}
					</Drawer.Popup>
				</Drawer.Viewport>
			</Drawer.Portal>
		</Drawer.Root>
	);
}

/** A frame's title part: Elanor's modal's or drawer's. */
type FrameTitle = ComponentType<{ readonly className?: string; readonly children: ReactNode }>;

/** A frame's close part, rendered as the given button: Elanor's modal's or drawer's. */
type FrameClose = ComponentType<{ readonly render: ReactElement; readonly children: ReactNode }>;

/** The sheet's head: ‹ (a phone's section), the title, ✕. */
function Head({
	title,
	back,
	Title,
	Close,
}: {
	readonly title: string;
	readonly back?: ReactNode;
	readonly Title: FrameTitle;
	readonly Close: FrameClose;
}) {
	const { t } = useMessages(messages);
	return (
		<Stack align="center" direction="row" gap="small">
			{back}
			<Title className={styles.title}>{title}</Title>
			<Close
				render={
					// The frame's close asks `onOpenChange(false)`: the model closes once.
					<IconButton aria-label={t("close")} className={styles.touch} data-coding-settings-close="" />
				}
			>
				<CloseIcon />
			</Close>
		</Stack>
	);
}

/** The entries in their groups: the registry's sections, then This place, then You, each group under its heading. */
function Entries({
	model,
	render,
	list,
}: {
	readonly model: SettingsModel;
	readonly render: (entry: SheetEntry) => ReactNode;
	/** A phone's: each group one list of rows in the one row look (`ChoiceRow`), every row on one grid. */
	readonly list?: boolean;
}) {
	const { t } = useMessages(messages);
	const group = (of: SheetEntry["group"]) => {
		const rows = model.entries.filter((entry) => entry.group === of).map(render);
		return list === true ? <ChoiceList>{rows}</ChoiceList> : <Stack gap="xxSmall">{rows}</Stack>;
	};
	return (
		<Stack align={list === true ? "stretch" : undefined} gap="small">
			{group("sections")}
			<Heading className={styles.group} level={3} size={6}>
				{t("thisPlace")}
			</Heading>
			{group("place")}
			<Heading className={styles.group} level={3} size={6}>
				{t("you")}
			</Heading>
			{group("you")}
		</Stack>
	);
}

/** An entry's one line on a phone's list. */
function SummaryLine({ summary, workspace }: { readonly summary: Summary; readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const line = (() => {
		switch (summary.kind) {
			case "loading":
				return t("summaryLoading");
			case "from":
				return <FromLabel from={summary.from} />;
			case "none":
				return t("summaryNone");
			case "count":
				return String(summary.count);
			case "own":
				return <summary.Summary workspace={workspace} />;
			case "nothing":
				return null;
		}
	})();
	return (
		<span className={styles.summary} data-coding-settings-summary="">
			{line}
		</span>
	);
}

/** The shown entry: a registry section through `SettingsSectionView`, else one of the sheet's own. */
function Shown({ id, model }: { readonly id: string; readonly model: SettingsModel }) {
	const section = model.sections.find((one) => one.id === id);
	const body = (() => {
		if (section !== undefined) return <SettingsSectionView model={model} section={section} />;
		switch (id) {
			case OTHER_SECTION:
				return <OtherHereView model={model} />;
			case FROM_ABOVE_SECTION:
				return <FromAboveView model={model} />;
			case PEOPLE_SECTION:
				return <Share workspace={model.people.workspace} />;
			case YOU_SECTION:
				return model.you.person === undefined ? null : <PersonName person={model.you.person} />;
			default:
				return null;
		}
	})();
	return (
		<section className={styles.section} data-coding-settings-section={id}>
			{body}
		</section>
	);
}

/** In place of the sections of a level that went for the reader. */
function Denied() {
	const { t } = useMessages(messages);
	return <Text data-coding-settings-denied="">{t("notAvailable")}</Text>;
}

/** "All settings": the base's Settings face of the level, outside the app. */
function AllSettings({ model }: { readonly model: SettingsModel }) {
	const { t } = useMessages(messages);
	const host = useViewHost();
	return (
		<div className={styles.foot}>
			<Button
				className={styles.touch}
				data-coding-all-settings=""
				hierarchy="tertiary"
				onClick={() => host.openTarget({ kind: "workspace", workspace: model.level }, { kind: "settings" })}
			>
				{t("allSettings")}
			</Button>
		</div>
	);
}
