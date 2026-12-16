// The cards of the control plugin's agent tools (target §18, "Tool cards").
// Apply's and restart's `standalone`: an apply or a restart is something people should see without opening the script
// that made it; reading the configuration changes nothing.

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
