// The rail's top "+ New" (target §20, "The rail"): a press starts a session at the rail's root (the start screen; the
// add sheet where the root makes no session), and its ⋯ (shown as a row's is: rail.module.css's `.reveal`) lists
// "New <kind>" for each kind the `Recommended` registry puts first at the root in the coding app (a session: the start
// screen; another: the add sheet on its make form), then "New thing…", the add sheet at the root. A menu on a desktop
// (Back closes it), the row sheet on a phone.
// The start opener is read here alone: it changes with each move in the app, and the rail around would render with it.

import { IconButton, Menu } from "@earendil-works/elanor-react";
import type { KindName } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	ActionRow,
	AddIcon,
	AddThing,
	MoreHorizIcon,
	Recommended,
	RowList,
	RowSheet,
	useKindIcon,
	useMessages,
	useNames,
	useNarrowViewport,
	usePopup,
	useRegistry,
} from "@earendil-works/p4/v1/web";
import { type ComponentType, useContext, useMemo, useRef, useState } from "react";
import { messages } from "./messages.ts";
import { CodingApp } from "./plugin.ts";
import styles from "./rail.module.css";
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

/** "+ New" and its ⋯ at the top of the rail over `model` (see the file's head); nothing where the root offers nothing. */
export function RailNew({ model }: { readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const narrow = useNarrowViewport();
	const answer = model.source.useFacts(model.root);
	const root = answer.kind === "ready" ? answer.value : undefined;
	const openStart = useContext(StartOpener);
	const newSession = useNewSession();
	const entries = useEntries(root);
	const [adding, setAdding] = useState<Adding>();
	if (!model.offersAny(root)) return null;
	const startsSession = root?.makes.includes(SessionWorkspace.name) === true;
	// A pick: a session starts on the start screen, any other kind on the add sheet.
	const choose = (entry: NewEntry) => {
		if (entry.kind === "kind" && entry.name === SessionWorkspace.name) openStart(model.root);
		else setAdding({ start: entry.kind === "kind" ? entry.name : undefined });
	};
	return (
		<div className={styles.top}>
			<button
				className={styles.plainRow}
				data-coding-new=""
				data-narrow={narrow ? "" : undefined}
				onClick={() => (startsSession ? openStart(model.root) : setAdding({ start: undefined }))}
				type="button"
			>
				<AddIcon />
				<span className={styles.name}>{t("new")}</span>
			</button>
			<span className={styles.reveal}>
				{narrow ? (
					<PhoneMore entries={entries} onChoose={choose} />
				) : (
					<DesktopMore entries={entries} onChoose={choose} />
				)}
			</span>
			{adding === undefined ? null : (
				<AddThing
					instead={newSession}
					onAdded={() => setAdding(undefined)}
					onClose={() => setAdding(undefined)}
					opens
					start={adding.start === undefined ? undefined : { kind: adding.start }}
					workspace={model.root}
				/>
			)}
		</div>
	);
}

/**
 * The ⋯'s entries at the root (`root`, its facts): the kinds `Recommended` puts first there in the coding app that the
 * reader may make, in its order, then "New thing…"; one array while they stay.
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
		return [
			...kinds.map(
				(name): NewEntry => ({ kind: "kind", name, title: t("newKind", names.kind(name)), Icon: iconOf(name) }),
			),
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
	const popup = usePopup();
	// A pick that opens the add sheet: the menu's close leaves the focus to the sheet, not to its trigger.
	const toSheet = useRef(false);
	return (
		<Menu.Root {...popup}>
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
						finalFocus={() => {
							const back = !toSheet.current;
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
