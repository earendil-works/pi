// The command menu's commands on the session defaults new sessions start from (target §21, "Commands and keys"),
// written as `defaults-write.ts` says (the nearest at or above a place, only the field changed) and handled only where
// the reader may write them. Set current model as default: the holder of a model choice renders `MakeDefaultCommand`
// (`MakeDefaultCommandView`; a session's composer, the start screen) while it shows one, a page with that choice as its
// one pick, written into the defaults at its place. Set default model… and Change default location…: a view showing a
// place renders `PlaceDefaultsCommands` (`DefaultsCommandsView`; the session's commands at a session, so those above
// it, and the plugin's page hold at Global, where no session view has the focus): the models new sessions there may
// use, as the model picker lists them (`ModelChoices`), the defaults' one checked, a pick keeping their thinking level;
// and the location page (`location-page.tsx`) over the defaults' location. No default keys.

import type { FacetSelf, WorkspaceId } from "@earendil-works/p4/v1";
import type { ModelChoice } from "@earendil-works/p4/v1/harness";
import { type Command, command, FolderIcon, SmartToyIcon, useCommand } from "@earendil-works/p4/v1/web";
import { CommandGroup, CommandItem } from "@earendil-works/p4/v1/web/commands";
import { ModelChoices, useSessionModels } from "@earendil-works/p4/v1/web/providers";
import type { MakeDefaultCommandProps } from "./contract.web.ts";
import { type Defaults, useDefaults } from "./defaults-write.ts";
import { locationPage } from "./location-page.tsx";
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
 * thing, and the pages, by Pi's id).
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
	const known = nearest.kind === "ready" ? nearest.defaults : undefined;
	useCommand(
		DefaultModel,
		write === undefined
			? undefined
			: () => ({ page: <DefaultModelPage listed={listed} place={place} write={write} /> }),
	);
	useCommand(
		DefaultLocation,
		write === undefined || nearest.kind !== "ready"
			? undefined
			: () =>
					locationPage({
						workspace: place,
						value: known?.location ?? null,
						nullIsHome: true,
						onChange: (location) => write({ location }),
					}),
	);
	return null;
}

/**
 * Set default model…'s page: the models new sessions at `place` may use, the defaults' one checked, read live by the
 * handler's keys (their list at `listed`, their thing at `place`), so the page shares the handler's holds.
 */
function DefaultModelPage({
	place,
	listed,
	write,
}: {
	readonly place: WorkspaceId;
	readonly listed: WorkspaceId;
	readonly write: Write;
}) {
	const offered = useSessionModels(place, "new");
	const nearest = useNearestDefaultsAt(listed, place);
	if (offered.kind !== "ready" || nearest.kind !== "ready") return null;
	return (
		<ModelChoices
			models={offered.rows}
			onPick={(choice) => write({ model: choice })}
			value={nearest.defaults?.model ?? null}
		/>
	);
}
