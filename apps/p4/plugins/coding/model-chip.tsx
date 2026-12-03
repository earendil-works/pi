// The session header's model chip (ERNDL-1278): what was chosen for the main conversation (desired), not what last
// ran: its own setting, else the session's model. The agent thing is the session's fixed one, the last row of its kind
// (rows come nearest last) linked right here. A picker for a holder of Configure, which sets the main conversation's
// model; a plain chip for anyone else. A refused choice (the model no longer offered) says why beside it.

import { Text } from "@earendil-works/elanor-react";
import { AgentKind, MAIN_CONVERSATION, withTicks } from "@earendil-works/p4/v1";
import {
	ModelPicker,
	useAction,
	useHeld,
	useLive,
	useSessionModels,
	useThings,
	useWatch,
} from "@earendil-works/p4/v1/web";

/** Session `session`'s model chip; nothing until its agent thing is held. */
export function ModelChip({ session }: { readonly session: string }) {
	const listed = useThings(session, { of: AgentKind });
	const nearest = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const here = nearest?.from === null ? nearest : undefined;
	const agent = useLive(
		useHeld(AgentKind.contract, here === undefined ? undefined : { workspace: session, thing: here.id }),
	);
	const read = agent === undefined ? undefined : withTicks(agent, "read");
	const settings = useWatch(read?.settings);
	const sessionModel = useWatch(read?.model);
	const models = useSessionModels(session);
	const action = useAction();
	if (settings === undefined || sessionModel === undefined) return null;
	const chosen = settings.rows.find((row) => row.conversation === MAIN_CONVERSATION)?.model;
	const settable = agent === undefined ? undefined : withTicks(agent, "configure");
	return (
		<span data-coding-model-chip="">
			<ModelPicker
				models={models}
				onChange={
					settable === undefined
						? undefined
						: (model) => action.run((ctx) => settable.setModel({ conversation: MAIN_CONVERSATION, model }, ctx))
				}
				value={chosen !== undefined ? chosen : sessionModel}
			/>
			{action.error === undefined ? null : (
				<Text data-coding-model-error="" role="alert">
					{action.error}
				</Text>
			)}
		</span>
	);
}
