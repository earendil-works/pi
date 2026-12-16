// Where a new session is made (the start screen's Where): a searchable list of the places at and below the rail's root
// where the person may make a session. The trigger reads only the chosen place; the list is held only while it shows,
// so the places below the root and their changes reach the page only then. Where the person may make a project at the
// root, the list ends with "New project…": its make form in the add sheet, the project made chosen at once.

import { Button, Stack } from "@earendil-works/elanor-react";
import { type KindName, matchesWords, mayMake, Pi, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	AddIcon,
	AddThing,
	CheckIcon,
	ChoiceRow,
	ErrorLine,
	KeyboardArrowDownIcon,
	NotAvailable,
	PickerShell,
	RowList,
	SearchField,
	useKindIcon,
	useMessages,
	useNames,
	useRolePlaces,
	useWorkspace,
	type WholeHold,
} from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * One place on the list: its id, kind, name, the names of the places above it from the root, and the text it is found
 * and sorted by (its path and name, made once).
 */
type Place = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly path: string;
	readonly text: string;
};

/** What the trigger reads of the chosen place. */
const INFO = ["info"] as const;

/** The picker (see the file's head): `value` the chosen place, `root` the top of the list. */
export function PlacePicker({
	root,
	value,
	onChange,
}: {
	readonly root: WorkspaceId;
	readonly value: WorkspaceId;
	readonly onChange: (place: WorkspaceId) => void;
}) {
	const { t } = useMessages(messages);
	const names = useNames();
	const held = useWorkspace(value, INFO);
	const chosen = held.kind === "ready" ? held.held.data.info : undefined;
	const iconOf = useKindIcon();
	const Icon = chosen === undefined ? undefined : iconOf(chosen.kind);
	// The add sheet making a project at the root, opened from the list's "New project…".
	const [making, setMaking] = useState(false);
	const shown =
		chosen !== undefined
			? names.place(chosen.kind, chosen.name)
			: held.kind === "unavailable"
				? t("notAvailable")
				: held.kind === "failed"
					? held.error
					: "";
	return (
		<>
			<PickerShell
				data={{ "data-coding-where-popup": "" }}
				title={t("whereTitle")}
				trigger={
					<Button
						className={styles.whereTrigger}
						data-coding-where={value}
						density="compact"
						hierarchy="tertiary"
						iconEnd={<KeyboardArrowDownIcon />}
						iconStart={Icon === undefined ? undefined : <Icon />}
					>
						<span className={styles.whereName}>{shown}</span>
					</Button>
				}
			>
				{(close) => (
					<PlaceList
						onNewProject={() => {
							close();
							setMaking(true);
						}}
						onPick={(place) => {
							onChange(place);
							close();
						}}
						root={root}
						value={value}
					/>
				)}
			</PickerShell>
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

/** What the list reads of the root: what the person may make there (a project, for "New project…"). */
const MAKES = ["makes"] as const;

/** What `makes` asks the places of: where a session may be made. */
const MAKES_SESSION = { makes: SessionWorkspace } as const;

/**
 * The places at and below `root` where the person may make a session (`useRolePlaces` with the session kind's make
 * rule over their role there): the root first, the rest by path and name; the list's state while it has none.
 */
function usePlaces(root: WorkspaceId): WholeHold<Place> {
	const held = useRolePlaces(root, MAKES_SESSION);
	const names = useNames();
	return useMemo(() => {
		if (held.kind !== "ready") return held;
		const places = held.rows.map((row): Place => {
			// The path from Pi down to the place, itself last: shown without Pi, where every path starts.
			const path = row.path
				.slice(1, -1)
				.map((step) => step.name)
				.join(" › ");
			const name = names.place(row.kind, row.name);
			return {
				workspace: row.workspace,
				kind: row.kind,
				name,
				path,
				text: path === "" ? name : `${path} › ${name}`,
			};
		});
		// The root first, the rest by path and name.
		const top = (place: Place) => (place.kind === Pi.name ? 0 : 1);
		return { kind: "ready", rows: places.sort((a, b) => top(a) - top(b) || a.text.localeCompare(b.text)) };
	}, [held, names]);
}

/**
 * The searchable list of the places at and below `root`: a field, then each place matching it as a row, the chosen one
 * ✓, then "New project…" where the person may make one at the root.
 */
function PlaceList({
	root,
	value,
	onPick,
	onNewProject,
}: {
	readonly root: WorkspaceId;
	readonly value: WorkspaceId;
	readonly onPick: (place: WorkspaceId) => void;
	readonly onNewProject: () => void;
}) {
	const { t } = useMessages(messages);
	const places = usePlaces(root);
	const top = useWorkspace(root, MAKES);
	const newProject = top.kind === "ready" && mayMake(top.held.data.makes, Project);
	const iconOf = useKindIcon();
	const [query, setQuery] = useState("");
	if (places.kind === "loading") return null;
	if (places.kind === "unavailable") return <NotAvailable />;
	if (places.kind === "failed") return <ErrorLine text={places.error} />;
	const shown = places.rows.filter((place) => matchesWords(place.text, query));
	return (
		<Stack gap="small">
			<SearchField
				data={{ "data-coding-where-query": "" }}
				onChange={setQuery}
				placeholder={t("findPlace")}
				value={query}
			/>
			<RowList>
				{shown.map((place) => (
					<ChoiceRow
						current={place.workspace === value}
						data={{ "data-coding-where-place": place.workspace }}
						end={
							<>
								<span>{place.path}</span>
								{place.workspace === value ? <CheckIcon /> : null}
							</>
						}
						Icon={iconOf(place.kind)}
						key={place.workspace}
						name={place.name}
						onChoose={() => onPick(place.workspace)}
					/>
				))}
				{newProject ? (
					<ChoiceRow
						current={false}
						data={{ "data-coding-where-new-project": "" }}
						Icon={AddIcon}
						name={t("newProject")}
						onChoose={onNewProject}
					/>
				) : null}
			</RowList>
		</Stack>
	);
}
