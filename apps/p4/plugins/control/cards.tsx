// The cards of the control plugin's agent tools (target §18, "Tool cards").
// Apply's, restart's, switch's, the plugin source changes' and the new plugin's `standalone`: each is something people
// should see without opening the script that made it; reading the configuration, the plugins' list or the sources, and
// a check, change nothing. A source change given one source names it, as the call's arguments give it.

import { Text } from "@earendil-works/elanor-react";
import type { MessageData } from "@earendil-works/p4/v1";
import { useMessageText } from "@earendil-works/p4/v1/web";
import type { CardCall, NestedCall, ToolCard } from "@earendil-works/p4/v1/web/transcript";
import { messages } from "./messages.ts";

/** The apply's card: applying, applied, or failed with what failed. */
export const APPLY_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: applyWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardApplying") }),
	summary: (count) => ({ message: messages.message("cardApplies", count), count }),
	callDetail: ({ call }) => <Said call={call} words={applyWords(call)} />,
	standalone: true,
};

/** The restart's card: restarting, restarted, or failed (refused, cut off, not restarted). */
export const RESTART_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: restartWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardRestarting") }),
	summary: (count) => ({ message: messages.message("cardRestarts", count), count }),
	callDetail: ({ call }) => <Said call={call} words={restartWords(call)} />,
	standalone: true,
};

/** The config tool's card: reading, read, or failed. */
export const CONFIG_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: configWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardConfigReading") }),
	summary: (count) => ({ message: messages.message("cardConfigReads", count), count }),
	callDetail: ({ call }) => <Said call={call} words={configWords(call)} />,
};

/** The switch's card: turning plugins on or off, turned on or off, or failed (refused, not delivered everywhere). */
export const SWITCH_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: switchWords(call) }),
	running: (call) => ({ kind: "tool", verb: switchWords(call) }),
	summary: (count) => ({ message: messages.message("cardSwitches", count), count }),
	callDetail: ({ call }) => <Said call={call} words={switchWords(call)} />,
	standalone: true,
};

/** The list tool's card: listing, listed, or failed. */
export const LIST_CARD: ToolCard = {
	describe: (call) => ({ kind: "tool", verb: listWords(call) }),
	running: () => ({ kind: "tool", verb: messages.message("cardListing") }),
	summary: (count) => ({ message: messages.message("cardLists", count), count }),
	callDetail: ({ call }) => <Said call={call} words={listWords(call)} />,
};

/** A switch's words: which plugin (or how many) it turns on or off, then turned, or failed. */
function switchWords(call: CardCall): MessageData {
	if (failed(call)) return messages.message("cardSwitchFailed");
	const done = call.status === "done";
	const asked = switchOf(call);
	if (asked === undefined) return messages.message(done ? "cardSwitched" : "cardSwitching");
	const [first = "", ...more] = asked.plugins;
	const count = more.length + 1;
	if (asked.on)
		return done ? messages.message("cardTurnedOn", first, count) : messages.message("cardTurningOn", first, count);
	return done ? messages.message("cardTurnedOff", first, count) : messages.message("cardTurningOff", first, count);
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

/** A list's words: listing, listed, or failed. */
function listWords(call: CardCall): MessageData {
	return messages.message(failed(call) ? "cardListFailed" : call.status === "done" ? "cardListed" : "cardListing");
}

/**
 * A plugin source tool's three words (running, done, failed) and its summary; `named`, for a tool given one source, the
 * running and done words naming it.
 */
type SourceWords = {
	readonly running: MessageData;
	readonly done: MessageData;
	readonly failed: MessageData;
	readonly named?: { running(source: string): MessageData; done(source: string): MessageData };
	summary(count: number): MessageData;
};

/** A plugin source tool's card; `standalone` for one that changes what runs. */
function sourceCard(words: SourceWords, standalone: boolean): ToolCard {
	const { named } = words;
	const running = (call: CardCall) => {
		const source = sourceOf(call);
		return named === undefined || source === undefined ? words.running : named.running(source);
	};
	const said = (call: CardCall) => {
		if (failed(call)) return words.failed;
		if (call.status !== "done") return running(call);
		const source = sourceOf(call);
		return named === undefined || source === undefined ? words.done : named.done(source);
	};
	return {
		describe: (call) => ({ kind: "tool", verb: said(call) }),
		running: (call) => ({ kind: "tool", verb: running(call) }),
		summary: (count) => ({ message: words.summary(count), count }),
		callDetail: ({ call }) => <Said call={call} words={said(call)} />,
		...(standalone ? { standalone: true } : {}),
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
		summary: (count) => messages.message("cardSourcesReads", count),
	},
	false,
);

/** The update checks: checking, checked, or failed. */
export const CHECK_UPDATES_CARD = sourceCard(
	{
		running: messages.message("cardChecking"),
		done: messages.message("cardChecked"),
		failed: messages.message("cardCheckFailed"),
		summary: (count) => messages.message("cardChecks", count),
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
		summary: (count) => messages.message("cardInstalls", count),
	},
	true,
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
		summary: (count) => messages.message("cardRemovals", count),
	},
	true,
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
		summary: (count) => messages.message("cardUpdates", count),
	},
	true,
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
		summary: (count) => messages.message("cardRetries", count),
	},
	true,
);

/** A new plugin: making, made, or failed (refused, or made with an install that failed or isn't known). */
export const NEW_CARD = sourceCard(
	{
		running: messages.message("cardMaking"),
		done: messages.message("cardMade"),
		failed: messages.message("cardMakeFailed"),
		summary: (count) => messages.message("cardMakes", count),
	},
	true,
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
 * A script's call as its own row: its words, then its lines as it has them (its output while its script runs, else
 * its error), one text per line.
 */
function Said({ call, words }: { readonly call: NestedCall; readonly words: MessageData }) {
	const text = useMessageText();
	const lines = (call.output ?? call.error ?? "").split("\n").filter((line) => line !== "");
	return (
		<div data-control-call={call.name}>
			<Text>{text(words)}</Text>
			{lines.map((line, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: one text's lines keep their places.
				<Text key={i}>{line}</Text>
			))}
		</div>
	);
}
