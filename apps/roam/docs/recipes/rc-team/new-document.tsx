// "New document": a button that opens a sheet (Back closes it first) with the name, made with the workspace's Make; the
// form lives in the open sheet, so each opening starts clean and a late answer acts on no later one.
import { Button, Input, Stack } from "@earendil-works/elanor-react";
import { mayMake, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import {
	ErrorLine,
	SheetFrame,
	useAction,
	useLinks,
	useMakeIn,
	useMessages,
	useSheet,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { messages } from "./messages.ts";

/** What the button reads of the workspace: what the reader may make there. */
const MAKES = ["makes"] as const;

/** The button and its sheet; nothing while the workspace offers no documents to make. */
export function NewDocument({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, MAKES);
	if (hold.kind !== "ready" || !mayMake(hold.held.data.makes, DocumentKind)) return null;
	// The sheet's owner is mounted only while the make is offered: losing it unmounts the owner, and its open sheet
	// leaves its history entry with it.
	return <NewDocumentSheet workspace={workspace} />;
}

/** The button and the sheet it opens, which owns the sheet's history entry. */
function NewDocumentSheet({ workspace }: { readonly workspace: WorkspaceId }) {
	const sheet = useSheet();
	const { t } = useMessages(messages);
	return (
		<>
			<Button data-team-new onClick={() => sheet.open("new-document")}>
				{t("newDocument")}
			</Button>
			{sheet.isOpen("new-document") && (
				<SheetFrame title={t("newDocument")} onClose={() => sheet.close()}>
					<NewDocumentForm close={sheet.close} workspace={workspace} />
				</SheetFrame>
			)}
		</>
	);
}

/**
 * The sheet's form, one per opening: its name, its call and its refusal start fresh each time the sheet opens. A make
 * that answers after its sheet closed (Back) commits all the same, but neither navigates nor closes the sheet open now.
 */
function NewDocumentForm({ workspace, close }: { readonly workspace: WorkspaceId; readonly close: () => void }) {
	const makeIn = useMakeIn();
	const links = useLinks();
	const action = useAction();
	const [name, setName] = useState("");
	const { t } = useMessages(messages);
	// Whether this opening is still shown: false once its sheet closed (Back unmounts the form).
	const shown = useRef(false);
	useEffect(() => {
		shown.current = true;
		return () => {
			shown.current = false;
		};
	}, []);
	const make = async () => {
		const made = await action.run((ctx) => makeIn(workspace, DocumentKind, { name: name.trim(), input: {} }, ctx));
		if (made.kind !== "done" || !shown.current) return;
		links.open({ kind: "thing", workspace, thing: made.value.thing }); // the page navigates; a host shows it its way
		close(); // a navigation's page took the sheet's entry and closed it; else this does
	};
	return (
		<Stack gap="small">
			<Input
				aria-label={t("name")}
				disabled={action.pending}
				value={name}
				onChange={(event) => setName(event.currentTarget.value)}
			/>
			<Button hierarchy="primary" pending={action.pending} disabled={name.trim() === ""} onClick={make}>
				{t("make")}
			</Button>
			<ErrorLine text={action.error} />
		</Stack>
	);
}
