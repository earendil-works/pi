// The transcript's cards of the agents' terminal tools, with the terminal a call used still there as an item card, as
// the `open` tool's shown thing (its Open in the session's side pane). The card needs the terminal's id: a call's
// `details` carry it, a settled script's call its subject.

import { CodeSnippet, FileCard, IconButton, Text, Tooltip } from "@earendil-works/elanor-react";
import type { FacetSelf, JsonObject, JsonValue } from "@earendil-works/pi-roam/v1";
import { OpenInFullIcon, TerminalIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import {
	type CardCall,
	type Label,
	type NestedCall,
	type ToolCall,
	type ToolCard,
	toolCard,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { CALL_LINES, callLine, type LineOf, usedTerminal } from "./call-line.ts";
import type { TerminalSubject } from "./contract.ts";
import { TerminalsPane } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tool-cards.module.css";
import { CAPTURE_TOOL, CLOSE_TOOL, LIST_TOOL, OPEN_TOOL, READ_TOOL, SEND_TOOL } from "./tool-names.ts";

/** Gives the six terminal tools their cards in every transcript: a terminal opened a row and a card of its own. */
export function terminalToolCards(self: FacetSelf): void {
	toolCard(self, OPEN_TOOL, linkedCard(CALL_LINES[OPEN_TOOL]));
	for (const tool of [SEND_TOOL, READ_TOOL, CAPTURE_TOOL, LIST_TOOL, CLOSE_TOOL] as const)
		toolCard(self, tool, plainCard(CALL_LINES[tool]));
}

/**
 * The card of a tool whose call used a terminal still there: its line, its output, the link to the terminal, from the
 * call's details or, a settled script's call, its subject. A row of its own also inside a script (`standalone`): a
 * terminal the agent opened is something people should see without opening anything; that row is the call's line and
 * the terminal's item card (`item`), its output its step's.
 */
function linkedCard(line: LineOf): ToolCard {
	return {
		...plainCard(line),
		hasResult: (call) => used(call) !== undefined,
		result: ({ call }) => <OpenLink used={used(call)} />,
		callDetail: ({ call }) => (
			<>
				<NestedOutput call={call} />
				<OpenLink used={used(call)} />
			</>
		),
		standalone: true,
		item: ({ call }) => <OpenLink used={used(call)} />,
	};
}

/** The terminal `call` used: its details', else its subject's (a settled script's call keeps no details). */
function used(call: {
	readonly details?: JsonValue;
	readonly subject?: JsonObject | null;
}): TerminalSubject | undefined {
	return usedTerminal(call.details) ?? usedTerminal(call.subject ?? undefined);
}

/** The card of a tool whose call leaves no terminal to open (list, close): its line and its output. */
function plainCard(line: LineOf): ToolCard {
	const label = (call: CardCall): Label => {
		const object = callLine(line, call.args);
		return { kind: "command", verb: messages.message("cardTerminal", object), object };
	};
	return {
		describe: (call) => label(call),
		running: label,
		summary: (count, place) => ({ message: messages.message("cardTerminals", count, place), count }),
		detail: Output,
		callDetail: NestedOutput,
	};
}

/**
 * The terminal a call used as an item card, as the `open` tool's shown thing is (Elanor's `FileCard`): the terminal's
 * icon, "Terminal N" (its press opens it) and Open, in the session's side pane; nothing where there is no
 * session area, or no terminal.
 */
function OpenLink({ used }: { readonly used: TerminalSubject | undefined }) {
	const { t } = useMessages(messages);
	const side = useSessionSide();
	if (side === undefined || used === undefined) return null;
	const title = t("cardTerminalTitle", used.window);
	const label = t("cardOpen", title);
	const open = () => side.open(TerminalsPane, used.terminal);
	return (
		<FileCard.Root className={styles.card} data-terminals-card={used.terminal}>
			<FileCard.Icon>
				<TerminalIcon />
			</FileCard.Icon>
			<FileCard.Title render={<button onClick={open} type="button" />}>{title}</FileCard.Title>
			<FileCard.Description>{t("itemOpened")}</FileCard.Description>
			<FileCard.Actions>
				<Tooltip.Root>
					<Tooltip.Trigger
						render={
							<IconButton
								aria-label={label}
								data-terminals-open={used.terminal}
								hierarchy="tertiary"
								onClick={open}
							>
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
