// The first-login ask (ERNDL-1275, page-only): where a session is about to be made and no model provider reaches the
// reader there (`NewSessionModels` empty), a notice with Sign in, which opens the add dialog over the kinds
// implementing `ModelProviderV1` (the sign-in is the kind's own make step). It goes once a provider reaches them.

import { Button } from "@earendil-works/elanor-react";
import { ModelProviderV1, type WorkspaceId } from "@earendil-works/p4/v1";
import { AddThing, useMessages, useNewSessionModels } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { Empty } from "./empty.tsx";
import { messages } from "./messages.ts";

/** The notice for `workspace` while no model reaches a new session there; nothing otherwise (and while loading). */
export function FirstLogin({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const rows = useNewSessionModels(workspace);
	const [adding, setAdding] = useState(false);
	if (rows === undefined || rows.length > 0) return null;
	return (
		<>
			<Empty data="first-login" text={t("noModelYet")}>
				<Button data-coding-sign-in="" onClick={() => setAdding(true)}>
					{t("signIn")}
				</Button>
			</Empty>
			{adding ? (
				<AddThing
					kind={ModelProviderV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={workspace}
				/>
			) : null}
		</>
	);
}
