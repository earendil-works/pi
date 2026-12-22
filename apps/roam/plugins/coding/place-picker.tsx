// Where a new session is made (the start screen's Where): its trigger names the chosen place (or shows its holder's
// words instead) and opens the command menu on the place page, as the folder pill opens the location page: the places
// at and below the rail's root where the person may make a session, Global named "No project" there, the chosen one
// checked, found by the menu's words; then "New project…" where the person may make a project at the root (its make
// form in the add sheet once the menu closed, the project made chosen at once). For a holder that lets the person pick
// a folder without a project, the chosen project is a chip in the field, and taking it away (Backspace in the empty
// field) means no project: the page becomes the location page at the root, a "No project" chip in the field, as "No
// project" picked does; taking that chip away lists the places again, no chip. A project is a folder to people, so
// removing it asks for the folder at once; a scratch folder is the location page's first row there. The places are
// held only while the page shows. Read only while the commands plugin is off (no menu to open): the words alone.

import { Button } from "@earendil-works/elanor-react";
import { type KindName, mayMake, Pi, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	AddThing,
	CheckIcon,
	KeyboardArrowDownIcon,
	useKindIcon,
	useMessages,
	useNames,
	useRolePlaces,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuChip,
	useCommandMenuInput,
	useCommandMenuQuery,
	useOpenCommandMenu,
} from "@earendil-works/pi-roam/v1/web/commands";
import { LocationPage, type LocationPageProps } from "@earendil-works/pi-roam/v1/web/sessions";
import { type ReactNode, useMemo, useState } from "react";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";

/** What the trigger reads of the chosen place. */
const INFO = ["info"] as const;

/**
 * The picker (see the file's head): `value` the chosen place, `root` the top of the list; `label` the trigger's words in
 * the place's stead (none: its icon and name); `folder` given, no project is a folder picked on the location page over
 * that choice.
 */
export function PlacePicker({
	root,
	value,
	onChange,
	label,
	folder,
}: {
	readonly root: WorkspaceId;
	readonly value: WorkspaceId;
	readonly onChange: (place: WorkspaceId) => void;
	readonly label?: ReactNode;
	readonly folder?: LocationPageProps | undefined;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(value, INFO);
	const chosen = held.kind === "ready" ? held.held.data.info : undefined;
	const iconOf = useKindIcon();
	const open = useOpenCommandMenu();
	const Icon = chosen === undefined || label !== undefined ? undefined : iconOf(chosen.kind);
	// The add sheet making a project at the root, opened from the page's "New project…".
	const [making, setMaking] = useState(false);
	const shown =
		label !== undefined
			? label
			: chosen !== undefined
				? names.place(chosen.kind, chosen.name)
				: held.kind === "unavailable"
					? t("notAvailable")
					: held.kind === "failed"
						? held.error
						: "";
	if (open === undefined)
		return (
			<span className={styles.whereRead} data-coding-where={value}>
				{Icon === undefined ? null : <Icon />}
				<span className={styles.whereName}>{shown}</span>
			</span>
		);
	const press = () =>
		open({
			title: t("changeProject"),
			page: (
				<PlacePage
					folder={folder}
					onNewProject={() => setMaking(true)}
					onPick={onChange}
					root={root}
					value={value}
				/>
			),
		});
	return (
		<>
			<Button
				className={styles.whereTrigger}
				data-coding-where={value}
				density="compact"
				hierarchy="tertiary"
				iconEnd={<KeyboardArrowDownIcon />}
				iconStart={Icon === undefined ? undefined : <Icon />}
				onClick={press}
			>
				<span className={styles.whereName}>{shown}</span>
			</Button>
			{making ? (
				<AddThing
					onAdded={(added) => {
						setMaking(false);
						if (added.kind === "workspace") onChange(added.workspace);
					}}
					onClose={() => setMaking(false)}
					start={MAKE_PROJECT}
					workspace={root}
				/>
			) : null}
		</>
	);
}

/** The add sheet's start: the project's make form. */
const MAKE_PROJECT = { kind: Project.name } as const;

/**
 * One place on the page: its id, kind, name, what its row's hint says (the names of the places above it from the root;
 * Global's own name for Global, named "No project" here), and the text it is found by (made once).
 */
type Place = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly hint: string;
	readonly text: string;
};

/** What the page reads of the root: what the person may make there (a project, for "New project…"). */
const MAKES = ["makes"] as const;

/**
 * What the place page shows: the places with the chosen project as a chip (`current`), the places with no chip once
 * a chip was taken away (`choosing`), or the location page for no project (`folder`).
 */
type Shown = { readonly kind: "current" } | { readonly kind: "choosing" } | { readonly kind: "folder" };

/**
 * The place page (see the file's head): the places at and below `root` matching the menu's words, `value` checked, a
 * pick handed to `onPick`; "New project…" calling `onNewProject` where the person may make one at the root; with
 * `folder`, no project goes on to its location page.
 */
function PlacePage({
	root,
	value,
	onPick,
	onNewProject,
	folder,
}: {
	readonly root: WorkspaceId;
	readonly value: WorkspaceId;
	readonly onPick: (place: WorkspaceId) => void;
	readonly onNewProject: () => void;
	readonly folder: LocationPageProps | undefined;
}) {
	const { t } = useMessages(messages);
	const places = usePlaces(root);
	const top = useWorkspace(root, MAKES);
	const newProject = top.kind === "ready" && mayMake(top.held.data.makes, Project);
	const iconOf = useKindIcon();
	const query = useCommandMenuQuery();
	const input = useCommandMenuInput();
	const [shown, setShown] = useState<Shown>(CURRENT);
	const toFolder = () => {
		setShown(FOLDER);
		input.setQuery("");
	};
	// The chosen project, a chip only where no project means a folder: at Global there is no project to take away.
	const chosen =
		folder === undefined || places.kind !== "ready"
			? undefined
			: places.rows.find((place) => place.workspace === value && place.kind !== Pi.name);
	useCommandMenuChip(
		shown.kind === "folder"
			? { label: t("noProject"), onRemove: () => setShown(CHOOSING) }
			: shown.kind === "current" && chosen !== undefined
				? { label: chosen.name, onRemove: toFolder }
				: undefined,
	);
	if (shown.kind === "folder" && folder !== undefined) return <LocationPage {...folder} />;
	switch (places.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <CommandGroup title={messages.message("notAvailable")}>{null}</CommandGroup>;
		case "failed":
			return <CommandGroup title={messages.message("errorText", places.error)}>{null}</CommandGroup>;
	}
	// Those the words match, best first, else in the list's order (the root first, the rest by path and name).
	const matching = places.rows
		.map((place) => ({ place, score: rankLabel(query, place.text) }))
		.filter(({ score }) => score > 0)
		.sort((a, b) => b.score - a.score)
		.map(({ place }) => place);
	const makeTitle = t("newProject");
	return (
		<CommandGroup title={messages.message("whereTitle")}>
			{matching.map((place) => {
				const icon = place.workspace === value ? CheckIcon : iconOf(place.kind);
				// No project with a folder to pick goes on to the location page; else it is Global, picked.
				return place.kind === Pi.name && folder !== undefined ? (
					<CommandItem
						hint={place.hint}
						icon={icon}
						key={place.workspace}
						onContinue={toFolder}
						title={place.name}
					/>
				) : (
					<CommandItem
						hint={place.hint}
						icon={icon}
						key={place.workspace}
						onPick={() => onPick(place.workspace)}
						title={place.name}
					/>
				);
			})}
			{newProject && rankLabel(query, makeTitle) > 0 ? (
				<CommandItem icon={AddIcon} onPick={onNewProject} title={makeTitle} />
			) : null}
		</CommandGroup>
	);
}

const CURRENT: Shown = { kind: "current" };

const CHOOSING: Shown = { kind: "choosing" };

const FOLDER: Shown = { kind: "folder" };

/** What `makes` asks the places of: where a session may be made. */
const MAKES_SESSION = { makes: SessionWorkspace } as const;

/**
 * The places at and below `root` where the person may make a session (`useRolePlaces` with the session kind's make
 * rule over their role there): the root first, the rest by path and name; the list's state while it has none.
 */
function usePlaces(root: WorkspaceId): WholeHold<Place> {
	const held = useRolePlaces(root, MAKES_SESSION);
	const names = useNames();
	const { t } = useMessages(messages);
	const noProject = t("noProject");
	return useMemo(() => {
		if (held.kind !== "ready") return held;
		const places = held.rows.map((row): Place => {
			// The path from Pi down to the place, itself last: shown without Pi, where every path starts.
			const path = row.path
				.slice(1, -1)
				.map((step) => step.name)
				.join(" › ");
			const name = names.place(row.kind, row.name);
			// Global is where a session with no project is made: named so here, its own name beside it, found by both.
			if (row.kind === Pi.name)
				return {
					workspace: row.workspace,
					kind: row.kind,
					name: noProject,
					hint: name,
					text: `${noProject} ${name}`,
				};
			return {
				workspace: row.workspace,
				kind: row.kind,
				name,
				hint: path,
				text: path === "" ? name : `${path} › ${name}`,
			};
		});
		const top = (place: Place) => (place.kind === Pi.name ? 0 : 1);
		return { kind: "ready", rows: places.sort((a, b) => top(a) - top(b) || a.text.localeCompare(b.text)) };
	}, [held, names, noProject]);
}
