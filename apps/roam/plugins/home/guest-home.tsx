// The guest Home (`GuestHome`): Home for a person not present at Pi, a guest of places below it (a session or project
// shared with them) or signed in with no role anywhere. Everything the first run and the returning Home draw is about
// running the Pi (Global's things, model providers, Session defaults, Radius), none of which such a reader may read; so
// they get the greeting and the page's apps (the chrome's `AppTiles`: every listed app, each opening at Pi, where its
// app finds the reader's places: the coding app's rail shows the path down to them). With no role anywhere, a line says
// nothing is shared with them instead.

import { Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { AppTiles } from "@earendil-works/pi-roam/v1/web/chrome";
import { Greeting } from "./greeting.tsx";
import styles from "./guest-home.module.css";
import { messages } from "./messages.ts";

/** Whether the guest has a role somewhere below Pi (`places`: Pi held inert) or nowhere (`none`: Pi refused). */
export type GuestReach = "places" | "none";

/** The guest Home (see the file's head). */
export function GuestHome({ reach }: { readonly reach: GuestReach }) {
	const { t } = useMessages(messages);
	return (
		<div className={styles.guest} data-home-app="" data-home-guest={reach}>
			<Greeting />
			{reach === "places" ? (
				<div className={styles.apps}>
					<Text className={styles.lead} render={<p />}>
						{t("guestLead")}
					</Text>
					<AppTiles />
				</div>
			) : (
				<Text className={styles.lead} render={<p />}>
					{t("guestNothing")}
				</Text>
			)}
		</div>
	);
}
