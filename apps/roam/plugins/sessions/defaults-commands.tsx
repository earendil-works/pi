// The command menu's commands on the session defaults new sessions start from (target §21, "Commands and keys"),
// written as `defaults-write.ts` says (the nearest at or above a place, only the field changed) and handled only where
// the reader may write them. Set current model as default: the holder of a model choice renders `MakeDefaultCommand`
// (`MakeDefaultCommandView`; a session's composer, the start screen) while it shows one, a page with that choice as its
// one pick, written into the defaults at its place. Set default model…, Set default thinking level… and Change default
// location…: a view showing a place renders `PlaceDefaultsCommands` (`DefaultsCommandsView`; the session's commands at
// a session, so those above it, and the plugin's page hold at Global, where no session view has the focus). Their page
// names the place whose defaults it changes in a chip, at first the nearest defaults' place; Backspace takes the chip
// away and lists every place whose defaults the reader may write, Global first, any other found by name or path, a pick
// of one its chip again (its own defaults, else new ones made there from the values in effect: `useDefaultsIn`). A
// reader who can't write the nearest defaults gets them too while some place's are theirs to write, the page starting
// on the places. Below the chip: the models new sessions there may use, as the model picker lists them
// (`ModelChoices`), the defaults' one checked, a pick keeping their thinking level; the thinking levels of the
// defaults' model (`ThinkingChoices`, the levels the composer's picker offers for it), its level checked, a pick
// keeping the model; or the location page (`location-page.tsx`) over the defaults' location, its machine chip after the
// place's. No default keys.

import { type FacetSelf, type KindName, PI_WORKSPACE, Pi, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	AutoAwesomeIcon,
	CheckIcon,
	type Command,
	command,
	FolderIcon,
	SmartToyIcon,
	useCommand,
	useKindIcon,
	useNames,
	useRolePlaces,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuChip,
	useCommandMenuInput,
	useCommandMenuQuery,
} from "@earendil-works/pi-roam/v1/web/commands";
import { ModelChoices, ThinkingChoices, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useMemo, useState } from "react";
import { SessionDefaultsKind } from "./contract.ts";
import type { MakeDefaultCommandProps } from "./contract.web.ts";
import { type Defaults, useDefaults, useDefaultsIn } from "./defaults-write.ts";
import { LocationPage } from "./location-page.tsx";
import { messages } from "./messages.ts";
import { useNearestDefaultsAt } from "./nearest-defaults.ts";
import { sessionsPlugin } from "./plugin.ts";

/** Set current model as default: a page with the holder's choice as its one pick. */
export const MakeDefault: Command = {
	id: sessionsPlugin.id("make-default"),
	title: messages.message("makeDefault"),
	icon: SmartToyIcon,
};

/** Set default model…: a page of the models new sessions at the place may use. */
export const DefaultModel: Command = {
	id: sessionsPlugin.id("default-model"),
	title: messages.message("defaultModel"),
	icon: SmartToyIcon,
};

/** Set default thinking level…: a page of the thinking levels of the defaults' model. */
export const DefaultThinking: Command = {
	id: sessionsPlugin.id("default-thinking"),
	title: messages.message("defaultThinking"),
	icon: AutoAwesomeIcon,
};

/** Change default location…: the machines, then a machine's folders, for the defaults' location. */
export const DefaultLocation: Command = {
	id: sessionsPlugin.id("default-location"),
	title: messages.message("defaultLocation"),
	icon: FolderIcon,
};

/** Declares the commands on the session defaults from the sessions plugin's web facet. */
export function defaultsCommands(self: FacetSelf): void {
	command(self, MakeDefault);
	command(self, DefaultModel);
	command(self, DefaultThinking);
	command(self, DefaultLocation);
}

/** A write into the defaults (`useDefaults`'): what the pages' picks call. */
type Write = NonNullable<Defaults["write"]>;

/** `MakeDefaultCommand`'s implementation: the handler while the holder shows a choice and the reader may write it. */
export function MakeDefaultCommandView({ workspace, value, models }: MakeDefaultCommandProps) {
	const { write } = useDefaults(workspace, workspace);
	// The model's name as the models list it, else its id (one no longer offered).
	const row =
		value === null || value === undefined ? undefined : models?.find((each) => each.provider === value.provider);
	const name =
		value?.model === undefined
			? undefined
			: (row?.models.find((each) => each.model === value.model)?.name ?? value.model);
	useCommand(
		MakeDefault,
		write === undefined || value === null || value === undefined
			? undefined
			: () => ({ page: <MakeDefaultPage label={`${name} · ${value.thinking}`} model={value} write={write} /> }),
	);
	return null;
}

/** Set current model as default's page: the choice as its one pick, written into the defaults there. */
function MakeDefaultPage(props: { readonly model: ModelChoice; readonly label: string; readonly write: Write }) {
	return (
		<CommandGroup title={messages.message("defaultForNew")}>
			<CommandItem icon={SmartToyIcon} onPick={() => props.write({ model: props.model })} title={props.label} />
		</CommandGroup>
	);
}

/** `PlaceDefaultsCommands`' implementation: the handlers at `place` while the reader may write its defaults. */
export function DefaultsCommandsView({ place }: { readonly place: WorkspaceId }) {
	return <DefaultsHandlers defaults={useDefaults(place, place)} listed={place} place={place} />;
}

/**
 * The handlers over `defaults`, the nearest at `place` and their write, held by the caller with their list read at
 * `listed` (Global's page hold reads it through `PI_WORKSPACE` from its first render, before Pi's id answers; their
 * thing, and the pages, by Pi's id). Their page starts on them while the reader may write them; else, once they are
 * known, on the places whose defaults the reader may write (`ElsewhereHandlers`), so one who can't change the nearest
 * defaults still changes a project's.
 */
export function DefaultsHandlers({
	place,
	listed,
	defaults,
}: {
	readonly place: WorkspaceId;
	readonly listed: WorkspaceId;
	readonly defaults: Defaults;
}) {
	const { write, nearest } = defaults;
	if (write !== undefined) return <Handlers listed={listed} place={place} start={{ kind: "nearest", write }} />;
	return nearest.kind === "ready" ? <ElsewhereHandlers listed={listed} place={place} /> : null;
}

/** What the place list asks the places of: where the reader may make session defaults (also where some live). */
const MAKES_DEFAULTS = { makes: SessionDefaultsKind } as const;

/**
 * The handlers while the reader can't write the nearest defaults: mounted only while some place's defaults are theirs
 * to write (`useRolePlaces`, held only here and on the page's place list), their page starting on those places.
 */
function ElsewhereHandlers({ place, listed }: { readonly place: WorkspaceId; readonly listed: WorkspaceId }) {
	const places = useRolePlaces(PI_WORKSPACE, MAKES_DEFAULTS);
	if (places.kind !== "ready" || places.rows.length === 0) return null;
	return <Handlers listed={listed} place={place} start={FROM_PLACES} />;
}

/** Where a page starts that can't write the nearest defaults: the places, the nearest defaults' place checked. */
const FROM_PLACES: Target = { kind: "choosing", current: undefined };

/** Set default model…, Set default thinking level… and Change default location… at `place`, from `start`. */
function Handlers({
	place,
	listed,
	start,
}: {
	readonly place: WorkspaceId;
	readonly listed: WorkspaceId;
	readonly start: Target;
}) {
	useCommand(DefaultModel, () => ({
		page: <DefaultsPage edits="model" listed={listed} place={place} start={start} />,
	}));
	useCommand(DefaultThinking, () => ({
		page: <DefaultsPage edits="thinking" listed={listed} place={place} start={start} />,
	}));
	useCommand(DefaultLocation, () => ({
		page: <DefaultsPage edits="location" listed={listed} place={place} start={start} />,
	}));
	return null;
}

/**
 * What a defaults page changes: the model (Set default model…), its thinking level (Set default thinking level…) or the
 * location (Change default location…).
 */
type Edits = "model" | "thinking" | "location";

/**
 * Where a defaults page writes: the nearest defaults through the handler's write, those at a place the reader picked,
 * or none yet (its chip taken away: the places to pick from, the one it named checked, else the nearest defaults').
 */
type Target =
	| { readonly kind: "nearest"; readonly write: Write }
	| { readonly kind: "picked"; readonly place: WorkspaceId }
	| { readonly kind: "choosing"; readonly current: WorkspaceId | undefined };

/** What the chip reads of the place it names: its name. */
const INFO = ["info"] as const;

/**
 * Set default model…'s and Change default location…'s page, from `start`: the place whose defaults it changes a chip in
 * the field, at first the nearest defaults' (read by the handler's keys, so the page shares the handler's holds), and
 * below it what `edits` names there. Backspace in the empty field takes the chip away and the page lists every place
 * whose defaults the reader may write (`PlaceChoices`); a pick of one is the chip again.
 */
function DefaultsPage({
	edits,
	place,
	listed,
	start,
}: {
	readonly edits: Edits;
	readonly place: WorkspaceId;
	readonly listed: WorkspaceId;
	readonly start: Target;
}) {
	const [target, setTarget] = useState<Target>(start);
	const input = useCommandMenuInput();
	const nearest = useNearestDefaultsAt(listed, place);
	const shown =
		target.kind === "picked"
			? target.place
			: target.kind === "nearest" && nearest.kind === "ready"
				? nearest.home
				: undefined;
	const names = useNames();
	const named = useWorkspace(shown, INFO);
	const info = named.kind === "ready" ? named.held.data.info : undefined;
	// The root by its word ("Global"), never its stored name.
	const label = info === undefined ? undefined : names.place(info.kind, info.name);
	useCommandMenuChip(
		label === undefined ? undefined : { label, onRemove: () => setTarget({ kind: "choosing", current: shown }) },
	);
	switch (target.kind) {
		case "choosing":
			return (
				<PlaceChoices
					choose={(picked) => {
						setTarget({ kind: "picked", place: picked });
						input.setQuery("");
					}}
					current={target.current ?? (nearest.kind === "ready" ? nearest.home : undefined)}
				/>
			);
		case "nearest":
			return nearest.kind === "ready" ? (
				<Editing defaults={{ nearest, write: target.write }} edits={edits} models={place} place={place} />
			) : null;
		case "picked":
			return <PickedDefaults edits={edits} key={target.place} place={target.place} />;
	}
}

/** The defaults at a place the reader picked (`useDefaultsIn`: its own, else made there) and what `edits` names. */
function PickedDefaults({ edits, place }: { readonly edits: Edits; readonly place: WorkspaceId }) {
	const defaults = useDefaultsIn(place);
	return defaults.nearest.kind === "ready" ? (
		<Editing defaults={defaults} edits={edits} models={place} place={place} />
	) : null;
}

/**
 * What `edits` names over `defaults`: the models new sessions at `models` may use, as the model picker lists them
 * (`ModelChoices`), the defaults' one checked, a pick keeping their thinking level; the thinking levels of the defaults'
 * model there (`ThinkingChoices`), a pick keeping the model; or the location page (`location-page.tsx`) over the
 * defaults' location at `place`.
 */
function Editing({
	edits,
	place,
	models,
	defaults,
}: {
	readonly edits: Edits;
	readonly place: WorkspaceId;
	readonly models: WorkspaceId;
	readonly defaults: Defaults;
}) {
	const { nearest, write } = defaults;
	if (nearest.kind !== "ready" || write === undefined) return null;
	switch (edits) {
		case "model":
		case "thinking":
			return (
				<ModelPicks
					at={models}
					edits={edits}
					onPick={(choice) => write({ model: choice })}
					value={nearest.defaults?.model ?? null}
				/>
			);
		case "location":
			return (
				<LocationPage
					holder={{
						takes: "choice",
						workspace: place,
						value: nearest.defaults?.location ?? null,
						onChange: (location) => write({ location }),
					}}
				/>
			);
	}
}

/**
 * The models new sessions at `at` may use, or the thinking levels of `value`'s model there (as `edits` says), `value`
 * checked.
 */
function ModelPicks({
	at,
	edits,
	value,
	onPick,
}: {
	readonly at: WorkspaceId;
	readonly edits: "model" | "thinking";
	readonly value: ModelChoice | null;
	readonly onPick: (choice: ModelChoice) => ReturnType<Write>;
}) {
	const offered = useSessionModels(at, "new");
	if (offered.kind !== "ready") return null;
	return edits === "model" ? (
		<ModelChoices models={offered.rows} onPick={onPick} value={value} />
	) : (
		<ThinkingChoices models={offered.rows} onPick={onPick} value={value} />
	);
}

/**
 * The lowest score a typed query lists, as the composer's places do: a word, a prefix or a substring, never letters
 * merely in order.
 */
const MATCH_MIN = 50;

/** A place the list offers: its id and kind, its name as the page says it, and the path above it. */
type PlaceRow = {
	readonly workspace: WorkspaceId;
	readonly kind: KindName;
	readonly name: string;
	readonly path: string;
	readonly score: number;
};

/**
 * Every place where the reader may write session defaults (`useRolePlaces` with their kind's make rule: Editor, the
 * rung Edit on them takes too; never a session), matching the query by name or path: Global first, the rest by path
 * and name, or by how well they match while a query is typed (`MATCH_MIN`); each with the path above it, `current`
 * checked, a pick going on to it (`choose`).
 */
function PlaceChoices({
	current,
	choose,
}: {
	readonly current: WorkspaceId | undefined;
	readonly choose: (place: WorkspaceId) => void;
}) {
	const held = useRolePlaces(PI_WORKSPACE, MAKES_DEFAULTS);
	const names = useNames();
	const iconOf = useKindIcon();
	const query = useCommandMenuQuery();
	const rows = useMemo(() => {
		if (held.kind !== "ready") return [];
		const typed = query.trim() !== "";
		const found = held.rows.flatMap((row): PlaceRow[] => {
			// The path from Pi down to the place, without Pi (where every path starts) and the place itself.
			const path = row.path
				.slice(1, -1)
				.map((step) => step.name)
				.join(" › ");
			const name = names.place(row.kind, row.name);
			const score = rankLabel(query, path === "" ? name : `${path} › ${name}`);
			return !typed || score >= MATCH_MIN ? [{ workspace: row.workspace, kind: row.kind, name, path, score }] : [];
		});
		const top = (row: PlaceRow) => (row.kind === Pi.name ? 0 : 1);
		return found.sort(
			(a, b) =>
				top(a) - top(b) ||
				(typed ? b.score - a.score : 0) ||
				a.path.localeCompare(b.path) ||
				a.name.localeCompare(b.name),
		);
	}, [held, names, query]);
	if (held.kind === "failed")
		return <CommandGroup title={messages.message("errorText", held.error)}>{null}</CommandGroup>;
	return (
		<CommandGroup title={messages.message("defaultsWhere")}>
			{rows.map((row) => (
				<CommandItem
					hint={row.path === "" ? undefined : row.path}
					icon={row.workspace === current ? CheckIcon : iconOf(row.kind)}
					key={row.workspace}
					onContinue={() => choose(row.workspace)}
					title={row.name}
				/>
			))}
		</CommandGroup>
	);
}
