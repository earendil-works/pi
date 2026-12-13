// The transcript's cards of the agents' terminal tools: a call as one short line after the verb ("Terminal send 1:
// C-c", `call-line.ts`), its output in the detail (a failure without output: its error's words), and, for a call that
// used a terminal still there (open, send, read, capture), "Open terminal N", which opens it in the session's side pane
// (`TerminalsPane`). The link needs the terminal's id, which the call's `details` carry: a top-level call and a running
// script's call have them; a settled script keeps only its calls' cut arguments, so its calls show their line alone.

import { Button, CodeSnippet, Text } from "@earendil-works/elanor-react";
import type { FacetSelf } from "@earendil-works/p4/v1";
import { useMessages } from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import {
	type CardCall,
	type Label,
	type NestedCall,
	type ToolCall,
	type ToolCard,
	toolCard,
	useSessionSide,
} from "@earendil-works/p4/v1/web/transcript";
import { CALL_LINES, callLine, type LineOf, type UsedTerminal, usedTerminal } from "./call-line.ts";
import { TerminalsPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { CAPTURE_TOOL, CLOSE_TOOL, LIST_TOOL, OPEN_TOOL, READ_TOOL, SEND_TOOL } from "./tool-names.ts";

/** Gives the six terminal tools their cards in every transcript. */
export function terminalToolCards(self: FacetSelf): void {
	for (const tool of [OPEN_TOOL, SEND_TOOL, READ_TOOL, CAPTURE_TOOL] as const)
		toolCard(self, tool, linkedCard(CALL_LINES[tool]));
	for (const tool of [LIST_TOOL, CLOSE_TOOL] as const) toolCard(self, tool, plainCard(CALL_LINES[tool]));
}

/** The card of a tool whose call used a terminal still there: its line, its output, the link to the terminal. */
function linkedCard(line: LineOf): ToolCard {
	return {
		...plainCard(line),
		hasResult: (call) => (usedTerminal(call.details) === undefined ? false : "after"),
		result: ({ call }) => <OpenLink used={usedTerminal(call.details)} />,
		callDetail: ({ call }) => (
			<>
				<NestedOutput call={call} />
				<OpenLink used={usedTerminal(call.details)} />
			</>
		),
	};
}

/** The card of a tool whose call leaves no terminal to open (list, close): its line and its output. */
function plainCard(line: LineOf): ToolCard {
	const label = (call: CardCall): Label => ({
		kind: "command",
		verb: messages.message("cardTerminal"),
		object: callLine(line, call.args),
	});
	return {
		describe: (call) => ({ label: label(call) }),
		running: label,
		summary: (count) => ({ message: messages.message("cardTerminals", count), count }),
		detail: Output,
		callDetail: NestedOutput,
	};
}

/** "Open terminal N": opens the terminal in the session's side pane; nothing where there is none, or no terminal. */
function OpenLink({ used }: { readonly used: UsedTerminal | undefined }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	if (side === undefined || used === undefined) return null;
	return (
		<Button
			{...PANE_OPENS}
			data-terminals-open={used.terminal}
			density="compact"
			hierarchy="tertiary"
			onClick={() => side.open(TerminalsPane, used.terminal)}
		>
			{t("cardOpenTerminal", used.window)}
		</Button>
	);
}

/**
 * A call's output; for a failed call without any, why it failed (Durable's error diagnostics' words: the output leaves
 * them out); none while empty.
 */
function Output({ call }: { readonly call: ToolCall }) {
	const failed = call.status === "error" || call.status === "interrupted";
	const shown =
		call.output !== "" || !failed
			? call.output
			: call.diagnostics
					.filter((each) => each.severity === "error")
					.map((each) => each.message)
					.join("\n");
	return shown === "" ? null : <CodeSnippet data-terminals-failed={failed ? "" : undefined}>{shown}</CodeSnippet>;
}

/** A script's call's output while its script runs, else its error. */
function NestedOutput({ call }: { readonly call: NestedCall }) {
	if (call.output !== undefined && call.output !== "") return <CodeSnippet>{call.output}</CodeSnippet>;
	return call.error === undefined ? null : <Text>{call.error}</Text>;
}
