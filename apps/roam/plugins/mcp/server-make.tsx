// The MCP server's make form, as rows under the make step's frame (`MakeProps`). One column, desktop and phone alike.

import { type MakeProps, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import type { McpServerInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { checkedTransport, draftOf, NO_DRAFT, nameOf } from "./transport-draft.ts";
import { TransportFields } from "./transport-fields.tsx";

/** The form: see the file's head. */
export function McpServerMake({ onState, prefill }: MakeProps<McpServerInput>) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState(() => (prefill?.transport ? draftOf(prefill.transport) : NO_DRAFT));
	// One object per draft: the frame is told again only when it changes.
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	useMakeState(
		onState,
		() =>
			checked.kind === "ready"
				? { kind: "ready", input: { transport: checked.transport }, name: nameOf(checked.transport) }
				: { kind: "missing", line: t(checked.key) },
		[checked, t],
	);
	return (
		<div data-mcp-make="">
			<TransportFields onChange={setDraft} value={draft} />
		</div>
	);
}
