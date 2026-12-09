// The first-login ask (target §20; `FirstLogin`'s component): where a session is about to be made and no model provider
// reaches its agents there (`NewSessionModels` empty), a notice with Sign in, which opens the add sheet over the kinds
// implementing `ModelProviderV1` (the sign-in is the kind's own make form). It goes once a provider reaches them. One
// copy for every built-in drawing it (the session's make form, the coding app's start, a project's view).

import { Button, EmptyState } from "@earendil-works/elanor-react";
import { ModelProviderV1, type WorkspaceId } from "@earendil-works/p4/v1";
import { AddThing, useMessages, useNewSessionModels } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** The notice for `workspace` while no model reaches a new session there; nothing otherwise (and while loading). */
export function FirstLogin({ workspace }: { readonly workspace: WorkspaceId }) {
	const { t } = useMessages(messages);
	const rows = useNewSessionModels(workspace);
	const [adding, setAdding] = useState(false);
	if (rows === undefined || rows.length > 0) return null;
	return (
		<>
			<EmptyState.Root data-sessions-first-login="">
				<EmptyState.Body>
					<EmptyState.Copy>
						<EmptyState.Title level={3}>{t("noModelYet")}</EmptyState.Title>
					</EmptyState.Copy>
					<EmptyState.Actions>
						<Button data-sessions-sign-in="" onClick={() => setAdding(true)}>
							{t("signIn")}
						</Button>
					</EmptyState.Actions>
				</EmptyState.Body>
			</EmptyState.Root>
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
