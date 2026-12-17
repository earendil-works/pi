// Creates an MCP server in the session with the kind's registered make form.

import { Button, Stack } from "@earendil-works/elanor-react";
import { mayMake, type SessionId } from "@earendil-works/p4/v1";
import { McpServerKind, messages as mcpMessages } from "@earendil-works/p4/v1/mcp";
import {
	ErrorLine,
	InputRow,
	type MakeState,
	RowList,
	RowNote,
	useAction,
	useMessages,
	useRegistry,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { KindMake, ThingPages } from "@earendil-works/p4/v1/web/kit";
import { useLayoutEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";

const MAKES = ["makes"] as const;

/** Makes the server in this session and returns to the list if the form is still open. */
export function McpSettingsMake({ session, onMade }: { readonly session: SessionId; readonly onMade: () => void }) {
	const { t } = useMessages(messages);
	const { t: mcp } = useMessages(mcpMessages);
	const pages = useRegistry(ThingPages);
	const workspace = useWorkspace(session, MAKES);
	const make =
		workspace.kind === "ready" && mayMake(workspace.held.data.makes, McpServerKind)
			? workspace.held.can.make
			: undefined;
	const action = useAction(make);
	const [state, setState] = useState<MakeState<unknown>>({ kind: "waiting" });
	const [edited, setEdited] = useState<string>();
	const name = edited ?? (state.name || mcp("kindTitle"));
	// An answer can arrive after Back or closing Settings. It may have created the server, but should leave that view alone.
	const shown = useRef(false);
	useLayoutEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	if (workspace.kind === "failed") return <ErrorLine text={workspace.error} />;
	if (workspace.kind === "loading" || pages === undefined) return <RowNote>{t("loading")}</RowNote>;
	if (make === undefined || pages.get(McpServerKind.name)?.value.make === undefined) {
		return <RowNote>{t("notAvailable")}</RowNote>;
	}
	const ready = state.kind === "ready" && name.trim() !== "" && !action.pending;
	return (
		<form
			aria-busy={action.pending}
			data-loadout-mcp-form=""
			onSubmit={(event) => {
				event.preventDefault();
				if (!ready) return;
				void action
					.run((ctx) => make.makeThing({ kind: McpServerKind.name, name: name.trim(), input: state.input }, ctx))
					.then((result) => {
						if (result.kind === "done" && shown.current) onMade();
					});
			}}
		>
			<Stack align="stretch" gap="small">
				<RowList>
					<InputRow data={{ "data-loadout-mcp-name": "" }} label={t("name")} onChange={setEdited} value={name} />
				</RowList>
				<KindMake blocked={action.pending} kind={McpServerKind.name} onState={setState} workspace={session} />
				<ErrorLine text={action.error} />
				{state.kind === "missing" ? <RowNote>{state.line}</RowNote> : null}
				<Stack align="end">
					<Button data-loadout-mcp-make="" disabled={!ready} pending={action.pending} type="submit">
						{t("make")}
					</Button>
				</Stack>
			</Stack>
		</form>
	);
}
