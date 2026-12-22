// The act right after a provider connected in the first run (`ConnectedAct`), before Session defaults: Global's model
// providers as rows in the order they came (the one just connected on top, any added since under it: its mark, its
// name, how many models it offers); once the Pi is signed in to Radius, the ask to open this Pi from anywhere (its
// remote access, `RemoteOffer`); Add more providers (All model providers' add sheet over the act, only for whoever may
// make one) and Continue on to Session defaults.

import { Button } from "@earendil-works/elanor-react";
import type { ThingId, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { AddThing, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useRef, useState } from "react";
import styles from "./defaults-act.module.css";
import { useMakesProviders } from "./defaults-act.tsx";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { ProviderList } from "./models-act.tsx";
import { RemoteOffer } from "./radius-rows.tsx";
import rows from "./value-rows.module.css";

/** The act (see the file's head). */
export function ConnectedAct({
	pi,
	providers,
	onContinue,
}: {
	readonly pi: WorkspaceId;
	/** Global's model providers. */
	readonly providers: readonly GlobalThing[];
	/** Continue: on to Session defaults. */
	readonly onContinue: () => void;
}) {
	const { t } = useMessages(messages);
	const maker = useMakesProviders(pi);
	const [adding, setAdding] = useState(false);
	const shown = useArrivalOrder(providers);
	return (
		<>
			<div className={rows.rows} data-home-connected="">
				<ProviderList pi={pi} providers={shown} />
			</div>
			<RemoteOffer pi={pi} />
			<div className={styles.actions}>
				{maker ? (
					<Button data-home-add-providers="" hierarchy="secondary" onClick={() => setAdding(true)}>
						{t("addMoreProviders")}
					</Button>
				) : null}
				<Button className={styles.continue} hierarchy="primary" onClick={onContinue}>
					{t("continue")}
				</Button>
			</div>
			{adding ? (
				<AddThing
					kind={ModelProvider}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</>
	);
}

/** `providers` in the order they first showed here (Pi's list has its own order): the newest last. */
function useArrivalOrder(providers: readonly GlobalThing[]): readonly GlobalThing[] {
	const seen = useRef<ThingId[]>([]);
	for (const provider of providers) if (!seen.current.includes(provider.thing)) seen.current.push(provider.thing);
	const at = (provider: GlobalThing) => seen.current.indexOf(provider.thing);
	return providers.toSorted((a, b) => at(a) - at(b));
}
