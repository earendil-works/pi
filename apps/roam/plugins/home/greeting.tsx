// The greeting Home shows a person coming back: their initial beside "Welcome, <name>". The returning Home draws it in
// the hero's room (`first-run.tsx` `Welcome`), the guest Home at its top (`guest-home.tsx`).

import { Heading } from "@earendil-works/elanor-react";
import { useComponent, useMe, useMessages } from "@earendil-works/pi-roam/v1/web";
import { PersonInitial } from "@earendil-works/pi-roam/v1/web/chrome";
import styles from "./greeting.module.css";
import { messages } from "./messages.ts";

/** The signed-in person's initial and greeting; nothing for a reader who is no person. */
export function Greeting() {
	const { t } = useMessages(messages);
	const me = useMe();
	const Initial = useComponent(PersonInitial);
	if (me?.kind !== "person") return null;
	return (
		<div className={styles.greeting}>
			{Initial === undefined ? null : <Initial name={me.name} size="large" />}
			<Heading level={1} size={3}>
				{t("welcome", me.name)}
			</Heading>
		</div>
	);
}
