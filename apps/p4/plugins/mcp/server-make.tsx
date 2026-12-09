// The MCP server's make form, as rows under the make step's frame (`MakeProps`): how the server is reached
// (`TransportFields`); Make is held, with what is missing said, until the fields give a transport. The frame's name
// follows the address's host, or the command's first argument naming the server (`npx -y @acme/files` → `files`),
// until the person edits it. One column, desktop and phone alike.

import { type MakeProps, useMakeState, useMessages } from "@earendil-works/p4/v1/web";
import { useEffect, useMemo, useState } from "react";
import type { McpServerInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { checkedTransport, NO_DRAFT, nameOf } from "./transport-draft.ts";
import { TransportFields } from "./transport-fields.tsx";

/** The form: see the file's head. */
export function McpServerMake({ onState, suggestName }: MakeProps<McpServerInput>) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState(NO_DRAFT);
	// One object per draft: the frame is told again only when it changes.
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	useEffect(() => suggestName(checked.kind === "ready" ? nameOf(checked.transport) : ""), [checked, suggestName]);
	useMakeState(
		onState,
		() =>
			checked.kind === "ready"
				? { kind: "ready", input: { transport: checked.transport } }
				: { kind: "missing", line: t(checked.key) },
		[checked, t],
	);
	return (
		<div data-mcp-make="">
			<TransportFields onChange={setDraft} value={draft} />
		</div>
	);
}
