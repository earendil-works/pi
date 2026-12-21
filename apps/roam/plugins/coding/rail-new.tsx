// The rail's "+ New" row (target §20, "The rail"), and its icon alone in the compact rail (`RailNewIcon`, no ⋯): a
// press starts a session at the rail's root (the start screen; the add sheet where the root makes no session). The ⋯
// lists "New <kind>" for each kind the `Recommended` registry puts first at the root in the coding app (a session: the
// start screen; another: the add sheet on its make form), then "New Thing…", the add sheet at the root. A session and
// a project are named by words of their own, which a language makes agree with the noun; any other kind's title goes
// into `newKind`. A menu on a desktop (Back closes it), the row sheet on a phone. The start opener is read here alone:
// it changes with each move in the app, and the rail around would render with it.

import { Button, IconButton, Stack } from "@earendil-works/elanor-react";
import type { KindName } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ActionRow,
	AddIcon,
	AddThing,
	Menu,
	MoreHorizIcon,
	Recommended,
	RowList,
	RowSheet,
	useKindIcon,
	useMessages,
	useNames,
	useNarrowViewport,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useContext, useMemo, useRef, useState } from "react";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";
import styles from "./rail.module.css";
import { RailIconButton } from "./rail-icon-button.tsx";
import type { LevelFacts, RailModel } from "./rail-model.ts";
import { StartOpener, useNewSession } from "./start.tsx";

/** One entry of the ⋯: a recommended kind (`kind`), or the add sheet's whole list (`any`). */
type NewEntry =
	| {
			readonly kind: "kind";
			readonly name: KindName;
			readonly title: string;
			readonly Icon: ComponentType;
	  }
	| { readonly kind: "any"; readonly title: string };

/** What the add sheet opens on: the root's whole list, or one kind's make form. */
type Adding = { readonly start: KindName | undefined };

/** Only show the row when the reader can make something at the root. */
export function RailNew({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const action = useNewAction(model);
	const entries = useEntries(action.root);
	if (!action.offered) return null;
	return (
		<Stack align="center" className={styles.top} direction="row">
			<Button
				className={styles.newAction}
				data-coding-new=""
				hierarchy="tertiary"
				iconStart={<AddIcon />}
				onClick={action.press}
			>
				<span className={styles.name} data-coding-new-label="">
					{t("new")}
				</span>
			</Button>
			{narrow ? (
				<PhoneMore entries={entries} onChoose={action.choose} />
			) : (
				<DesktopMore entries={entries} onChoose={action.choose} />
			)}
			{action.sheet}
		</Stack>
	);
}

/** The compact rail's New: an icon alone, the row's press without its ⋯; named for what a press makes. */
export function RailNewIcon({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const action = useNewAction(model);
	if (!action.offered) return null;
	return (
		<>
			<RailIconButton
				data-coding-new=""
				label={t(action.startsSession ? "newSession" : "new")}
				onClick={action.press}
				side="inline-end"
			>
				<AddIcon />
			</RailIconButton>
			{action.sheet}
		</>
	);
}

/**
 * New at the rail's root: whether the reader may make anything there, a press (a session's start screen where the root
 * makes sessions, else the add sheet), a pick from the ⋯ and the add sheet while it is open.
 */
function useNewAction(model: RailModel) {
	const answer = model.source.useFacts(model.root);
	const root = answer.kind === "ready" ? answer.value : undefined;
	const openStart = useContext(StartOpener);
	const newSession = useNewSession();
	const [adding, setAdding] = useState<Adding>();
	const startsSession = root?.makes.includes(SessionWorkspace.name) === true;
	return {
		root,
		offered: model.offersAny(root),
		startsSession,
		press: () => (startsSession ? openStart(model.root) : setAdding({ start: undefined })),
		// A pick: a session starts on the start screen, any other kind on the add sheet.
		choose: (entry: NewEntry) => {
			if (entry.kind === "kind" && entry.name === SessionWorkspace.name) openStart(model.root);
			else setAdding({ start: entry.kind === "kind" ? entry.name : undefined });
		},
		sheet:
			adding === undefined ? null : (
				<AddThing
					instead={newSession}
					onAdded={() => setAdding(undefined)}
					onClose={() => setAdding(undefined)}
					opens
					start={adding.start === undefined ? undefined : { kind: adding.start }}
					workspace={model.root}
				/>
			),
	};
}

/** The kinds whose entry has words of its own: a kind's title in `newKind` can't agree with the words around it. */
const OWN_WORDS: ReadonlyMap<KindName, "newSession" | "newProject"> = new Map([
	[SessionWorkspace.name, "newSession"],
	[Project.name, "newProject"],
]);

/**
 * The ⋯'s entries at the root (`root`, its facts): the kinds `Recommended` puts first there in the coding app that the
 * reader may make, in its order, then "New Thing…"; one array while they stay.
 */
function useEntries(root: LevelFacts | undefined): readonly NewEntry[] {
	const { t } = useMessages(messages);
	const places = useRegistry(Recommended);
	const names = useNames();
	const iconOf = useKindIcon();
	const kind = root?.kind;
	const makes = root?.makes;
	return useMemo(() => {
		const kinds: KindName[] = [];
		for (const entry of kind === undefined ? [] : (places?.get(kind) ?? []))
			if (entry.app === undefined || entry.app === CodingApp)
				for (const { name } of entry.kinds)
					if (makes?.includes(name) === true && !kinds.includes(name)) kinds.push(name);
		const titleOf = (name: KindName) => {
			const own = OWN_WORDS.get(name);
			return own === undefined ? t("newKind", names.kind(name)) : t(own);
		};
		return [
			...kinds.map((name): NewEntry => ({ kind: "kind", name, title: titleOf(name), Icon: iconOf(name) })),
			{ kind: "any", title: t("newAny") },
		];
	}, [places, kind, makes, names, iconOf, t]);
}

/** An entry's key and marker. */
function keyOf(entry: NewEntry): string {
	return entry.kind === "kind" ? entry.name : "any";
}

/** The desktop's ⋯: a menu (Back closes it). */
function DesktopMore({
	entries,
	onChoose,
}: {
	readonly entries: readonly NewEntry[];
	readonly onChoose: (entry: NewEntry) => void;
}) {
	const { t } = useMessages(messages);
	// A pick that opens the add sheet: the menu's close leaves the focus to the sheet, not to its trigger.
	const toSheet = useRef(false);
	return (
		<Menu.Root>
			<Menu.Trigger
				render={
					<IconButton
						aria-label={t("newMore")}
						className={styles.more}
						data-coding-new-more=""
						density="compact"
						hierarchy="tertiary"
					/>
				}
			>
				<MoreHorizIcon />
			</Menu.Trigger>
			<Menu.Portal>
				<Menu.Positioner align="end" sideOffset={4}>
					<Menu.Popup
						data-coding-new-menu=""
						finalFocus={(closeType) => {
							// As on a session row, a pointer dismissal leaves focus off the hidden ⋯.
							const back = !toSheet.current && (closeType === "keyboard" || closeType === "");
							toSheet.current = false;
							return back;
						}}
					>
						{entries.map((entry) => (
							<Menu.Item
								closeOnClick
								data-coding-new-entry={keyOf(entry)}
								icon={entry.kind === "kind" ? <entry.Icon /> : <AddIcon />}
								key={keyOf(entry)}
								onClick={() => {
									toSheet.current = !(entry.kind === "kind" && entry.name === SessionWorkspace.name);
									onChoose(entry);
								}}
							>
								{entry.title}
							</Menu.Item>
						))}
					</Menu.Popup>
				</Menu.Positioner>
			</Menu.Portal>
		</Menu.Root>
	);
}

/**
 * The phone's ⋯: the row sheet. A session's start goes with the sheet open (the page takes its entry); the add sheet
 * opens once this sheet ended.
 */
function PhoneMore({
	entries,
	onChoose,
}: {
	readonly entries: readonly NewEntry[];
	readonly onChoose: (entry: NewEntry) => void;
}) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	// The entry whose add sheet opens once this sheet ended.
	const asked = useRef<NewEntry | undefined>(undefined);
	const ended = () => {
		setOpen(false);
		const entry = asked.current;
		asked.current = undefined;
		if (entry !== undefined) onChoose(entry);
	};
	return (
		<>
			<IconButton
				aria-label={t("newMore")}
				className={styles.touch}
				data-coding-new-more=""
				hierarchy="tertiary"
				onClick={() => setOpen(true)}
			>
				<MoreHorizIcon />
			</IconButton>
			{open ? (
				<RowSheet data={{ "data-coding-new-menu": "" }} Icon={AddIcon} line={null} onClose={ended} title={t("new")}>
					{({ close }) => (
						<RowList>
							{entries.map((entry) => (
								<ActionRow
									data={{ "data-coding-new-entry": keyOf(entry) }}
									Icon={entry.kind === "kind" ? entry.Icon : AddIcon}
									key={keyOf(entry)}
									label={entry.title}
									onChoose={() => {
										if (entry.kind === "kind" && entry.name === SessionWorkspace.name) onChoose(entry);
										else {
											asked.current = entry;
											close();
										}
									}}
									plain
								/>
							))}
						</RowList>
					)}
				</RowSheet>
			) : null}
		</>
	);
}
