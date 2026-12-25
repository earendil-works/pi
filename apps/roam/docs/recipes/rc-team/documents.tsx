// The documents view of a team: every document in it and in everything below it that the reader may open, the newest
// first, a page at a time, each a link to it with the name of the place it is in.
import { Button, ButtonLink, Stack, Text } from "@earendil-works/elanor-react";
import type { SelectionRow, ThingId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	useAction,
	useLinks,
	useMessages,
	useSelection,
	useTargetNames,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { memo } from "react";
import { TeamDocuments } from "./contract.ts";
import { messages } from "./messages.ts";
import { Unavailable } from "./unavailable.tsx";

/** Every document in `workspace` and below it. */
export function Documents({ workspace }: WorkspaceViewProps) {
	const documents = useSelection(TeamDocuments, { workspace });
	// The places' names, asked once for all the rows shown.
	const names = useTargetNames({
		workspaces: documents.kind === "ready" ? documents.rows.map(({ parent }) => parent) : [],
	});
	const links = useLinks();
	const action = useAction();
	const { t } = useMessages(messages);
	if (documents.kind === "loading") return <Text>{t("loading")}</Text>;
	if (documents.kind === "unavailable") return <Unavailable why={documents.why} />;
	if (documents.kind === "failed") return <ErrorLine text={documents.error} />;
	return (
		<Stack gap="xSmall" data-team-documents="">
			{documents.rows.length === 0 && <Text>{t("noDocuments")}</Text>}
			{documents.rows.map((row) => (
				<DocumentRow
					key={row.row}
					row={row}
					place={names.workspaces.get(row.parent)?.name}
					href={links.href({ kind: "thing", workspace: row.parent, thing: row.row })}
				/>
			))}
			{documents.moreAfter && (
				<Button
					hierarchy="tertiary"
					pending={action.pending}
					onClick={() => action.run((ctx) => documents.more(ctx))}
				>
					{t("more")}
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** One document: a link to it, its place's name beside it once known. */
const DocumentRow = memo(function DocumentRow(props: {
	readonly row: SelectionRow<ThingId>;
	readonly place: string | undefined;
	readonly href: string;
}) {
	return (
		<Stack direction="row" gap="small">
			<ButtonLink hierarchy="tertiary" data-team-document={props.row.row} href={props.href}>
				{props.row.name}
			</ButtonLink>
			{props.place !== undefined && <Text>{props.place}</Text>}
		</Stack>
	);
});
