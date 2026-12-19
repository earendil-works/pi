// The act right after a provider connected in the first run (`ConnectedAct`), before Session defaults: Global's model
// providers as rows (the one just connected, and any added since: its mark, its name, how many models it offers); Add
// more providers (All model providers' add sheet over the act, only for whoever may make one) and Continue on to
// Session defaults.

import { Button } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ModelProviderV5 } from "@earendil-works/p4/v1/providers";
import { AddThing, useMessages } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import styles from "./defaults-act.module.css";
import { useMakesProviders } from "./defaults-act.tsx";
import type { GlobalThing } from "./global-things.ts";
import { messages } from "./messages.ts";
import { ProviderList } from "./models-act.tsx";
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
	return (
		<>
			<div className={rows.rows} data-home-connected="">
				<ProviderList pi={pi} providers={providers} />
			</div>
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
					kind={ModelProviderV5}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</>
	);
}
