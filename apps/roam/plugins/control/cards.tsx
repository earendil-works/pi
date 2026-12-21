// The cards of the control plugin's agent tools (target §18, "Tool cards").
// Apply's, restart's, switch's, the plugin source changes' and the new plugin's `standalone`: each is something people
// should see without opening the script that made it; reading the configuration, the plugins' list or the sources, and
// a check, change nothing. A source change given one source names it, as the call's arguments give it. A call's row is
// its line and an item card (`item`, Elanor's `FileCard`, as a shown thing's): what it acted on (the plugin changes,
// the server, the plugins switched, the source, the new plugin), where it stands, and Plugins, the owner's Plugins
// page; what it answered is its step's, in the steps view.

import { FileCard, IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/pi-roam/v1";
import {
	homePath,
	navigate,
	OpenInFullIcon,
	RestartAltIcon,
	ShapesIcon,
	UploadFileIcon,
	useMessages,
	useMessageText,
} from "@earendil-works/pi-roam/v1/web";
import { PluginsApp } from "@earendil-works/pi-roam/v1/web/chrome";
import type { CardCall, ItemCall, Label, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ComponentType, useMemo } from "react";
import styles from "./cards.module.css";
import { messages } from "./messages.ts";

/** The apply's card: applying, applied, or failed with what failed. */
export const APPLY_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: applyWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardApplying") }),
	summary: (count, place) => ({ message: messages.message("cardApplies", count, place), count }),
	standalone: true,
	item: ({ call }) => <ApplyItem call={call} />,
};

/** The restart's card: restarting, restarted, or failed (refused, cut off, not restarted). */
export const RESTART_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: restartWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardRestarting") }),
	summary: (count, place) => ({ message: messages.message("cardRestarts", count, place), count }),
	standalone: true,
	item: ({ call }) => <RestartItem call={call} />,
};

/** The config tool's card: reading, read, or failed. */
export const CONFIG_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: configWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardConfigReading") }),
	summary: (count, place) => ({ message: messages.message("cardConfigReads", count, place), count }),
};

/** The switch's card: turning plugins on or off, turned on or off, or failed (refused, not delivered everywhere). */
export const SWITCH_CARD: ToolCard = {
	describe: (call) => switchLabel(call),
	running: (call) => switchLabel(call),
	summary: (count, place) => ({ message: messages.message("cardSwitches", count, place), count }),
	standalone: true,
	item: ({ call }) => <SwitchItem call={call} />,
};

/** The list tool's card: listing, listed, or failed. */
export const LIST_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: listWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardListing") }),
	summary: (count, place) => ({ message: messages.message("cardLists", count, place), count }),
};

/** The errors tool's card: reading, read, or failed. */
export const ERRORS_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: errorsWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardErrorsReading") }),
	summary: (count, place) => ({ message: messages.message("cardErrorsReads", count, place), count }),
};

/** A switch's words: the plugin (or how many) it turns on or off, then turned, or failed. */
function switchLabel(call: CardCall): Label {
	if (failed(call)) return { kind: "tool", verb: messages.message("cardSwitchFailed") };
	const done = call.status === "done";
	const asked = switchOf(call);
	if (asked === undefined) return { kind: "tool", verb: messages.message(done ? "cardSwitched" : "cardSwitching") };
	const [only, ...more] = asked.plugins;
	if (only !== undefined && more.length === 0) {
		const key = asked.on ? (done ? "cardTurnedOn" : "cardTurningOn") : done ? "cardTurnedOff" : "cardTurningOff";
		return { kind: "tool", verb: messages.message(key, only), object: only };
	}
	const key = asked.on
		? done
			? "cardTurnedOnMany"
			: "cardTurningOnMany"
		: done
			? "cardTurnedOffMany"
			: "cardTurningOffMany";
	return { kind: "tool", verb: messages.message(key, asked.plugins.length) };
}

/** The plugins a call switches and which way, from its whole arguments; `undefined` from cut ones. */
function switchOf(call: CardCall): { readonly plugins: readonly string[]; readonly on: boolean } | undefined {
	if (call.args.kind !== "object") return undefined;
	const { plugins, on } = call.args.value;
	// The arguments as the transcript keeps them: the model's request, which the tool checks, not the card.
	if (!Array.isArray(plugins) || typeof on !== "boolean") return undefined;
	const names = plugins.filter((name) => typeof name === "string");
	return names.length === 0 ? undefined : { plugins: names, on };
}

/** The errors tool's words: reading, read, or failed. */
function errorsWords(call: CardCall): MessageData {
	return messages.message(
		failed(call) ? "cardErrorsFailed" : call.status === "done" ? "cardErrorsRead" : "cardErrorsReading",
	);
}

/** A list's words: listing, listed, or failed. */
function listWords(call: CardCall): MessageData {
	return messages.message(failed(call) ? "cardListFailed" : call.status === "done" ? "cardListed" : "cardListing");
}

/**
 * A plugin source tool's three words (running, done, failed) and its summary; `named`, for a tool given one source, the
 * running and done words placing it (the card's object).
 */
type SourceWords = {
	readonly running: MessageData;
	readonly done: MessageData;
	readonly failed: MessageData;
	readonly named?: { running(source: string): MessageData; done(source: string): MessageData };
	summary(count: number, place: "first" | "later"): MessageData;
};

/**
 * A plugin source tool's card; `standalone` for one that changes what runs (`item`), its item card's word once done
 * (none: the new plugin's folder).
 */
function sourceCard(words: SourceWords, item: false | { readonly done: MessageData | undefined }): ToolCard {
	const { named } = words;
	const running = (call: CardCall): Label => {
		const source = sourceOf(call);
		return named === undefined || source === undefined
			? { kind: "tool", verb: words.running }
			: { kind: "tool", verb: named.running(source), object: source };
	};
	const said = (call: CardCall): Label => {
		if (failed(call)) return { kind: "tool", verb: words.failed };
		if (call.status !== "done") return running(call);
		const source = sourceOf(call);
		return named === undefined || source === undefined
			? { kind: "tool", verb: words.done }
			: { kind: "tool", verb: named.done(source), object: source };
	};
	return {
		describe: said,
		running,
		summary: (count, place) => ({ message: words.summary(count, place), count }),
		...(item === false
			? {}
			: {
					standalone: true,
					item: ({ call }: { readonly call: ItemCall }) => <SourceItem call={call} done={item.done} />,
				}),
	};
}

/** The source a call names, as its whole arguments give it; `undefined` from cut ones or none (Update all). */
function sourceOf(call: CardCall): string | undefined {
	if (call.args.kind !== "object") return undefined;
	const { source } = call.args.value;
	// The arguments as the transcript keeps them: the model's request, which the tool checks, not the card.
	return typeof source === "string" && source !== "" ? source : undefined;
}

/** The sources' list: reading, read, or failed. */
export const SOURCES_CARD = sourceCard(
	{
		running: messages.message("cardSourcesReading"),
		done: messages.message("cardSourcesRead"),
		failed: messages.message("cardSourcesFailed"),
		summary: (count, place) => messages.message("cardSourcesReads", count, place),
	},
	false,
);

/** The update checks: checking, checked, or failed. */
export const CHECK_UPDATES_CARD = sourceCard(
	{
		running: messages.message("cardChecking"),
		done: messages.message("cardChecked"),
		failed: messages.message("cardCheckFailed"),
		summary: (count, place) => messages.message("cardChecks", count, place),
	},
	false,
);

/** An install: installing, installed, or failed (refused, failed, pending, not rolled out). */
export const INSTALL_CARD = sourceCard(
	{
		running: messages.message("cardInstalling"),
		done: messages.message("cardInstalled"),
		named: {
			running: (source) => messages.message("cardInstallingSource", source),
			done: (source) => messages.message("cardInstalledSource", source),
		},
		failed: messages.message("cardInstallFailed"),
		summary: (count, place) => messages.message("cardInstalls", count, place),
	},
	{ done: messages.message("itemInstalled") },
);

/** A removal: removing, removed, or failed. */
export const REMOVE_CARD = sourceCard(
	{
		running: messages.message("cardRemoving"),
		done: messages.message("cardRemoved"),
		named: {
			running: (source) => messages.message("cardRemovingSource", source),
			done: (source) => messages.message("cardRemovedSource", source),
		},
		failed: messages.message("cardRemoveFailed"),
		summary: (count, place) => messages.message("cardRemovals", count, place),
	},
	{ done: messages.message("itemRemoved") },
);

/** An update: updating, updated, or failed. */
export const UPDATE_CARD = sourceCard(
	{
		running: messages.message("cardUpdating"),
		done: messages.message("cardUpdated"),
		named: {
			running: (source) => messages.message("cardUpdatingSource", source),
			done: (source) => messages.message("cardUpdatedSource", source),
		},
		failed: messages.message("cardUpdateFailed"),
		summary: (count, place) => messages.message("cardUpdates", count, place),
	},
	{ done: messages.message("itemUpdated") },
);

/** A retry: retrying, retried, or failed. */
export const RETRY_CARD = sourceCard(
	{
		running: messages.message("cardRetrying"),
		done: messages.message("cardRetried"),
		named: {
			running: (source) => messages.message("cardRetryingSource", source),
			done: (source) => messages.message("cardRetriedSource", source),
		},
		failed: messages.message("cardRetryFailed"),
		summary: (count, place) => messages.message("cardRetries", count, place),
	},
	{ done: messages.message("itemRetried") },
);

/** A new plugin: making, made, or failed (refused, or made with an install that failed or isn't known). */
export const NEW_CARD = sourceCard(
	{
		running: messages.message("cardMaking"),
		done: messages.message("cardMade"),
		failed: messages.message("cardMakeFailed"),
		summary: (count, place) => messages.message("cardMakes", count, place),
	},
	{ done: undefined },
);

/** A config read's words: reading, read, or failed. */
function configWords(call: CardCall): MessageData {
	return messages.message(
		failed(call) ? "cardConfigFailed" : call.status === "done" ? "cardConfigRead" : "cardConfigReading",
	);
}

/** An apply's words: applying, applied, or failed. */
function applyWords(call: CardCall): MessageData {
	return messages.message(failed(call) ? "cardApplyFailed" : call.status === "done" ? "cardApplied" : "cardApplying");
}

/** A restart's words: restarting, restarted, or failed. */
function restartWords(call: CardCall): MessageData {
	return messages.message(
		failed(call) ? "cardRestartFailed" : call.status === "done" ? "cardRestarted" : "cardRestarting",
	);
}

/** Whether a call ended in an error (a refusal, a failed apply) or was cut off. */
function failed(call: CardCall): boolean {
	return call.status === "error" || call.status === "interrupted" || call.status === "cancelled";
}

/**
 * A control tool's item card: its icon, what it acted on (`title`), where that stands (`state`, else working on it while
 * the call runs, its error once it failed) and Plugins, the owner's Plugins page.
 */
function ControlItem({
	call,
	icon: Icon,
	title,
	state,
}: {
	readonly call: ItemCall;
	readonly icon: ComponentType;
	readonly title: string;
	readonly state: string;
}) {
	const { t } = useMessages(messages);
	const label = t("itemOpenPlugins");
	const description = failed(call)
		? (firstLine(call.error ?? call.output) ?? t("itemFailed"))
		: call.status === "done"
			? state
			: t("itemWorking");
	return (
		<FileCard.Root className={styles.card} data-control-item={call.name} data-status={call.status}>
			<FileCard.Icon>
				<Icon />
			</FileCard.Icon>
			{/* A press anywhere on the card opens the Plugins page, as on a shown thing's card. */}
			<FileCard.Title render={<button onClick={() => navigate(PLUGINS_PAGE)} type="button" />}>
				{title}
			</FileCard.Title>
			<FileCard.Description>{description}</FileCard.Description>
			<FileCard.Actions>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton aria-label={label} hierarchy="tertiary" onClick={() => navigate(PLUGINS_PAGE)}>
								<OpenInFullIcon />
							</IconButton>
						}
					/>
					<Tooltip.Portal>
						<Tooltip.Positioner>
							<Tooltip.Popup>{label}</Tooltip.Popup>
						</Tooltip.Positioner>
					</Tooltip.Portal>
				</Tooltip.Root>
			</FileCard.Actions>
		</FileCard.Root>
	);
}

/** The owner's Plugins page (the chrome's Plugins app). */
const PLUGINS_PAGE = homePath([], PluginsApp);

/** An apply's item: the plugin changes, applied. */
function ApplyItem({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	return <ControlItem call={call} icon={UploadFileIcon} title={t("itemPluginChanges")} state={t("itemApplied")} />;
}

/** A restart's item: the server, restarted. */
function RestartItem({ call }: { readonly call: ItemCall }) {
	const { t } = useMessages(messages);
	return <ControlItem call={call} icon={RestartAltIcon} title={t("itemServer")} state={t("itemRestarted")} />;
}

/** A switch's item: the plugins it switched, on or off. */
function SwitchItem({ call }: { readonly call: ItemCall }) {
	const { t, locale } = useMessages(messages);
	const asked = switchOf(call);
	// The plugins' names listed as the reader's language lists them.
	const list = useMemo(() => new Intl.ListFormat(locale, { type: "conjunction" }), [locale]);
	return (
		<ControlItem
			call={call}
			icon={ShapesIcon}
			title={asked === undefined ? t("itemPlugins") : list.format(asked.plugins)}
			state={asked === undefined ? "" : t(asked.on ? "itemOn" : "itemOff")}
		/>
	);
}

/**
 * A source change's item: its source (every one for a call whose whole arguments name none: an update of all; a
 * source when its arguments were kept cut; a new plugin's name), and `done`.
 */
function SourceItem({ call, done }: { readonly call: ItemCall; readonly done: MessageData | undefined }) {
	const { t } = useMessages(messages);
	const text = useMessageText();
	const made = newOf(call);
	return (
		<ControlItem
			call={call}
			icon={ShapesIcon}
			title={made?.name ?? sourceOf(call) ?? t(call.args.kind === "object" ? "itemAllSources" : "itemSource")}
			state={done === undefined ? (made?.folder ?? "") : text(done)}
		/>
	);
}

/** A new plugin's name and folder, from its call's whole arguments; `undefined` from cut ones or another tool's. */
function newOf(call: CardCall): { readonly name: string; readonly folder: string } | undefined {
	if (call.args.kind !== "object") return undefined;
	const { name, folder } = call.args.value;
	// The arguments as the transcript keeps them: the model's request, which the tool checks, not the card.
	return typeof name === "string" && typeof folder === "string" ? { name, folder } : undefined;
}

/** A text's first line that isn't empty; none for no text. */
function firstLine(text: string | undefined): string | undefined {
	return text?.split("\n").find((line) => line.trim() !== "");
}
