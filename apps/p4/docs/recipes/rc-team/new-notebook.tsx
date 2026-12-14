// "New notebook": a button that opens a sheet (Back closes it first) with the name, made with the workspace's Make.
import { Button, Input, Stack, Text } from "@earendil-works/elanor-react";
import { mayMake, type WorkspaceId } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import {
	SheetFrame,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useSheet,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { PANE_OPENS } from "@earendil-works/p4/v1/web/layout";
import { useState } from "react";
import { messages } from "./messages.ts";

/** What the button reads of the workspace: what the reader may make there. */
const MAKES = ["makes"] as const;

/** The button and its sheet; nothing while the workspace offers no notebooks to make. */
export function NewNotebook({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, MAKES);
	if (hold.kind !== "ready" || !mayMake(hold.held.data.makes, NotesKind)) return null;
	// The sheet's owner is mounted only while the make is offered: losing it unmounts the owner, and its open sheet
	// leaves its history entry with it.
	return <NewNotebookSheet workspace={workspace} />;
}

/** The button and the sheet it opens, which owns the sheet's history entry. */
function NewNotebookSheet({ workspace }: { readonly workspace: WorkspaceId }) {
	const sheet = useSheet();
	const makeIn = useMakeIn();
	const links = useLinks();
	const action = useAction();
	const [name, setName] = useState("");
	const { t } = useMessages(messages);
	const make = () =>
		action.run(async (ctx) => {
			const { thing } = await makeIn(workspace, NotesKind, { name, input: {} }, ctx);
			links.open({ kind: "thing", workspace, thing }); // the page navigates; a host shows it its way
			sheet.close(); // a navigation's page took the sheet's entry and closed it; else this does
		});
	return (
		<>
			<Button {...PANE_OPENS} data-team-new onClick={() => sheet.open("new-notebook")}>
				{t("newNotebook")}
			</Button>
			{sheet.isOpen("new-notebook") && (
				<SheetFrame title={t("newNotebook")} onClose={() => sheet.close()}>
					<Stack gap="small">
						<Input aria-label={t("name")} value={name} onChange={(event) => setName(event.currentTarget.value)} />
						<Button hierarchy="primary" pending={action.pending} disabled={name.trim() === ""} onClick={make}>
							{t("make")}
						</Button>
						{action.error && <Text role="alert">{action.error}</Text>}
					</Stack>
				</SheetFrame>
			)}
		</>
	);
}
