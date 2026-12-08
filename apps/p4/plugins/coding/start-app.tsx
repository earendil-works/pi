// "Start app" (D958), a section of the coding app's settings sheet at the rail's root for the install's owners alone
// (`owners`): the app home draws for everyone whose address names none (`DefaultApp`). Its summary the app now; its
// section the global apps as rows, the current one ✓, a tap making it the start app (`DefaultApp.setApp`, the owner's
// `set` tick) at once.

import { Text } from "@earendil-works/elanor-react";
import { DefaultApp, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import {
	Apps,
	CheckIcon,
	ChoiceList,
	ChoiceRow,
	useAction,
	useHeld,
	useLive,
	useMessageText,
	useRegistry,
	useWatch,
} from "@earendil-works/p4/v1/web";

/** The start app's name now (the summary). */
export function StartAppSummary(_props: { readonly workspace: WorkspaceId }) {
	const text = useMessageText();
	const apps = useRegistry(Apps);
	const current = useWatch(useHeld(DefaultApp, {})?.app);
	const app = current === undefined || current === null ? undefined : apps?.byId.get(current)?.value;
	return <>{app === undefined ? "" : text(app.title)}</>;
}

/** The global apps as rows, the start app ✓; a tap sets it. */
export function StartAppSection(_props: { readonly workspace: WorkspaceId }) {
	const text = useMessageText();
	const apps = useRegistry(Apps);
	const held = useHeld(DefaultApp, {});
	const live = useLive(held);
	const current = useWatch(held?.app);
	const setter = live === undefined ? undefined : withTicks(live, "set");
	const action = useAction();
	const global = [...(apps?.byId.values() ?? [])].map(({ value }) => value).filter((app) => app.root === undefined);
	return (
		<>
			<ChoiceList>
				{global.map((app) => (
					<ChoiceRow
						current={app.app === current}
						data={{ "data-coding-start-app": app.app }}
						end={app.app === current ? <CheckIcon /> : undefined}
						Icon={app.Icon}
						key={app.app}
						name={text(app.title)}
						onChoose={
							setter === undefined || app.app === current
								? undefined
								: () => action.run((ctx) => setter.setApp({ app: app.app }, ctx))
						}
					/>
				))}
			</ChoiceList>
			{action.error === undefined ? null : <Text role="alert">{action.error}</Text>}
		</>
	);
}
