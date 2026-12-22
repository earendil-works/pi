// The menu's model commands (target §21, "Commands and keys"): Change model… and Thinking level…, handled by whoever
// holds a model choice it can change: the holder renders `ModelCommands` (`ModelCommandsView`; a session's composer
// with Configure, the start screen), whose handlers sit in the holder's command scope, so of several composers on a
// page the one around the focus wins. Each answers a page in the menu: the models as the picker lists them
// (`ModelChoices`: grouped by provider, the one in use first, then the providers the person chose from last on this
// device; ranked as its search while the query has words), or the thinking levels (`ThinkingChoices`: those the model
// runs at), only while the model reasons; the current one checked, a pick going to the holder's `onChange` (the
// composer's shows at once and says a refusal above its field, as the picker's pick). A page draws inside the menu,
// outside the holder's tree, from the node its handler answered: it reads the holder's choice through a store of the
// holder's own (`Live`), so it follows the models loading and a pick made meanwhile. Cmd+K lists Change model… among
// the first at an equal match (`priority` 1, as New session), and finds Thinking level… by "Change model thinking" too,
// so "model" lists it beside the model's other commands. No default keys.

import type { FacetSelf } from "@earendil-works/pi-roam/v1";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import {
	AutoAwesomeIcon,
	CheckIcon,
	type Command,
	command,
	SmartToyIcon,
	slotOf,
	useCommand,
	useHost,
} from "@earendil-works/pi-roam/v1/web";
import { CommandGroup, CommandItem, useCommandMenuQuery } from "@earendil-works/pi-roam/v1/web/commands";
import { useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { ModelChoicesProps, ModelCommandsProps, ThinkingChoicesProps } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { groupedModels, type ListedModel, listedProviders, rankedModels } from "./model-list.ts";
import { modelOffer, offeredModel } from "./model-offer.ts";
import { DEFAULT_LEVEL, RecentProviders, recentOf } from "./model-picker.tsx";
import { providersPlugin } from "./plugin.ts";
import { levelRunAt, levelsShown, offeredLevels } from "./thinking-levels.ts";

/** Change model…: a page of the models. */
export const ChangeModel: Command = {
	id: providersPlugin.id("change-model"),
	title: messages.message("changeModel"),
	priority: 1,
	icon: SmartToyIcon,
};

/** Thinking level…: a page of the levels, while the model reasons. */
export const ThinkingLevel: Command = {
	id: providersPlugin.id("thinking-level"),
	title: messages.message("thinkingLevelCommand"),
	searchTerms: [messages.message("modelThinkingLevel")],
	icon: AutoAwesomeIcon,
};

/** Declares the model commands from the providers plugin's web facet. */
export function modelCommands(self: FacetSelf): void {
	command(self, ChangeModel);
	command(self, ThinkingLevel);
}

/** `ModelCommands`' implementation: the handlers of a holder's choice (see the file's head). */
export function ModelCommandsView({ models, value, onChange }: ModelCommandsProps) {
	const live = useLive(useMemo<ModelCommandsProps>(() => ({ models, value, onChange }), [models, value, onChange]));
	const chosen = value === null ? undefined : offeredModel(models, value);
	useCommand(ChangeModel, () => ({ page: <ModelsPage live={live} /> }));
	useCommand(
		ThinkingLevel,
		value !== null && levelsShown(chosen) ? () => ({ page: <LevelsPage live={live} /> }) : undefined,
	);
	return null;
}

/** A value its holder sets as it renders, and readers outside its tree follow. */
type Live<T> = {
	readonly get: () => T;
	readonly subscribe: (listener: () => void) => () => void;
	readonly set: (value: T) => void;
};

/** A store of the holder's own for `value`, set to each new one after its render. */
function useLive<T>(value: T): Live<T> {
	const [live] = useState(() => liveOf(value));
	useLayoutEffect(() => live.set(value), [live, value]);
	return live;
}

/** A store holding `first` until set. */
function liveOf<T>(first: T): Live<T> {
	let value = first;
	const listeners = new Set<() => void>();
	return {
		get: () => value,
		subscribe: (listener) => {
			listeners.add(listener);
			return () => void listeners.delete(listener);
		},
		set: (next) => {
			value = next;
			for (const listener of listeners) listener();
		},
	};
}

/** Change model…'s page: the models, the current one checked; nothing while they load. */
function ModelsPage({ live }: { readonly live: Live<ModelCommandsProps> }) {
	const { models, value, onChange } = useSyncExternalStore(live.subscribe, live.get);
	if (models === undefined) return null;
	return <ModelChoicesView models={models} onPick={onChange} value={value} />;
}

/** Thinking level…'s page: the levels (`ThinkingChoices`), a pick going to the holder. */
function LevelsPage({ live }: { readonly live: Live<ModelCommandsProps> }) {
	const { models, value, onChange } = useSyncExternalStore(live.subscribe, live.get);
	return <ThinkingChoicesView models={models} onPick={onChange} value={value} />;
}

/**
 * `ThinkingChoices`' implementation: the model's levels matching the query, the one the choice runs at checked (see the
 * token).
 */
export function ThinkingChoicesView({ models, value, onPick }: ThinkingChoicesProps) {
	const query = useCommandMenuQuery();
	if (value === null) return <CommandGroup title={messages.message("noModelChosen")}>{null}</CommandGroup>;
	const chosen = offeredModel(models, value);
	if (!levelsShown(chosen)) return <CommandGroup title={messages.message("noThinkingLevels")}>{null}</CommandGroup>;
	const shown = levelRunAt(value.thinking, chosen);
	return (
		<CommandGroup title={messages.message("thinkingLevel")}>
			{offeredLevels(chosen)
				.filter((level) => rankLabel(query, level) > 0)
				.map((level) => (
					<CommandItem
						icon={level === shown ? CheckIcon : undefined}
						key={level}
						onPick={() => {
							// The level shown, picked again, changes nothing.
							if (level !== shown) return onPick({ ...value, thinking: level });
						}}
						title={level}
					/>
				))}
		</CommandGroup>
	);
}

/** `ModelChoices`' implementation: the models as a menu page's choices (see the file's head). */
export function ModelChoicesView({ models, value, onPick }: ModelChoicesProps) {
	const recent = slotOf(useHost(), RecentProviders);
	const query = useCommandMenuQuery();
	// Read as the page opens: the groups keep their order while it shows.
	const [order] = useState(() => recentOf(recent.read()));
	const listed = useMemo(() => listedProviders(models), [models]);
	const current = value?.provider;
	const groups = useMemo(() => groupedModels(listed, order, current), [listed, order, current]);
	const found = useMemo(() => rankedModels(groups, query), [groups, query]);
	if (modelOffer(models, null) === "none")
		return <CommandGroup title={messages.message("noModelsHere")}>{null}</CommandGroup>;
	const item = (each: ListedModel, hint?: string) => {
		const chosen = value !== null && value.provider === each.provider && value.model === each.info.model;
		const pick = () => {
			recent.set((before) => ({ ...before, [each.provider]: Date.now() }));
			// The model chosen already, picked again, changes nothing.
			if (!chosen)
				return onPick({
					provider: each.provider,
					model: each.info.model,
					thinking: value?.thinking ?? DEFAULT_LEVEL,
				});
		};
		return (
			<CommandItem
				hint={hint}
				icon={chosen ? CheckIcon : undefined}
				key={each.key}
				onPick={pick}
				title={each.info.name}
			/>
		);
	};
	if (found !== undefined)
		return (
			<CommandGroup title={messages.message(found.length === 0 ? "noneFound" : "modelsTitle")}>
				{found.map((each) => item(each, each.providerLabel))}
			</CommandGroup>
		);
	return groups.map((group) => (
		<CommandGroup key={group.provider} title={messages.message("providerText", group.providerLabel)}>
			{group.models.map((each) => item(each))}
		</CommandGroup>
	));
}
