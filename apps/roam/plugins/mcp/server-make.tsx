// The MCP server's make form, as rows under the make step's frame (`MakeProps`), the walkthrough to a service's own
// app on top (`service-setup.tsx`). One column, desktop and phone alike. The secret of the person's own app is staged
// on the server as it is typed (`use-staged-secret.ts`): Make waits for it.

import { Stack } from "@earendil-works/elanor-react";
import { type MakeProps, type MakeState, useMakeState, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useMemo, useState } from "react";
import type { McpServerInput } from "./contract.ts";
import { messages } from "./messages.ts";
import { ServiceSetup } from "./service-setup.tsx";
import { checkedTransport, draftOf, NO_DRAFT, nameOf, ownApp, serviceOfDraft } from "./transport-draft.ts";
import { ClientSecretRow, TransportFields } from "./transport-fields.tsx";
import { useStagedSecret } from "./use-staged-secret.ts";

/** The form: see the file's head. */
export function McpServerMake({ blocked, onState, prefill, workspace }: MakeProps<McpServerInput>) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState(() => (prefill?.transport ? draftOf(prefill.transport) : NO_DRAFT));
	const [typed, setTyped] = useState("");
	const secret = typed.trim();
	// One object per draft: the frame is told again only when it changes.
	const checked = useMemo(() => checkedTransport(draft), [draft]);
	// Only the own app's secret, and only while its field shows, reaches the server.
	const service = serviceOfDraft(draft);
	const own = ownApp(draft);
	const spaced = own && /\s/.test(secret);
	const staged = useStagedSecret(workspace, own && !spaced ? secret : "", blocked);
	useMakeState(onState, (): MakeState<McpServerInput> => {
		if (checked.kind === "missing")
			return { kind: "missing", line: t(checked.key), ...(service === undefined ? {} : { name: service.name }) };
		const { transport } = checked;
		const name = nameOf(transport);
		switch (staged.kind) {
			case "none":
				return spaced
					? { kind: "missing", line: t("badClientSecret"), name }
					: { kind: "ready", input: { transport }, name };
			case "staging":
				return { kind: "waiting", name };
			case "staged":
				return { kind: "ready", input: { transport, clientSecretHandle: staged.handle }, name };
			case "failed":
				return { kind: "missing", line: staged.line ?? t("staleClientSecret"), name };
		}
	}, [checked, service, spaced, staged, t]);
	return (
		<div data-mcp-make="">
			<Stack align="stretch" gap="small">
				{service === undefined ? null : (
					<ServiceSetup
						clientId={{ value: draft.clientId, onChange: (clientId) => setDraft({ ...draft, clientId }) }}
						service={service}
						end={{ kind: "make" }}
					/>
				)}
				<TransportFields
					clientIdAbove={service !== undefined}
					onChange={setDraft}
					onOtherService={() => setTyped("")}
					secret={<ClientSecretRow onChange={setTyped} placeholder={t("clientSecretOptional")} value={typed} />}
					value={draft}
				/>
			</Stack>
		</div>
	);
}
