// The home app (target §21, "Home"): a global app, the install's default, drawing home as a launcher. First, for the
// owner, the Radius plugin's `RadiusSetup` (signing this Pi in to Radius, step by step; without the Radius plugin, the
// static About Radius card under the tiles instead); then, while it applies, the first-login ask at Pi (the sessions
// plugin's `FirstLogin`: "Models", the owner's login import, the login import plugin's `ImportLogins`,
// its second card; once signed in to Radius, Radius's models reach Pi and it goes by itself) and the owner's restore of
// a new Pi (the backup plugin's `RestoreBackup`); then every app the reader can reach as tiles: the chrome's
// `AppTiles`, the app switcher's own entries, so new apps show up by themselves and the set and order are the
// switcher's. Its piece is none (`appView` without `route`); it reads no path or focus: at home both are empty, and
// named on a workspace (`?app=pi.home.app`) it draws the same launcher, its tiles keeping that path.

import { Container, Heading, Stack } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/p4/v1";
import { type AppProps, useComponent, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import { RestoreBackup } from "@earendil-works/p4/v1/web/backup";
import { AppTiles } from "@earendil-works/p4/v1/web/chrome";
import { ImportLogins } from "@earendil-works/p4/v1/web/login-import";
import { RadiusSetup } from "@earendil-works/p4/v1/web/radius";
import { FirstLogin } from "@earendil-works/p4/v1/web/sessions";
import type { ReactNode } from "react";
import { AboutRadius } from "./about-radius.tsx";
import styles from "./home.module.css";
import { messages } from "./messages.ts";

/** Home: the setup cards while they apply, then the app tiles. */
export function HomeAppView(_props: AppProps) {
	const { t } = useMessages(messages);
	const Tiles = useComponent(AppTiles);
	const Import = useComponent(ImportLogins);
	const Restore = useComponent(RestoreBackup);
	const Radius = useComponent(RadiusSetup);
	return (
		<Container className={styles.home} data-home-app="">
			<Stack align="stretch" direction="column" gap="large">
				{Radius === undefined ? null : <Radius />}
				<PiFirstLogin importCard={Import === undefined ? undefined : <Import />} />
				{Restore === undefined ? null : <Restore />}
				<Stack align="stretch" direction="column" gap="small">
					<Heading level={2} size={4}>
						{t("apps")}
					</Heading>
					{Tiles === undefined ? null : <Tiles />}
				</Stack>
				{Radius === undefined ? <AboutRadius /> : null}
			</Stack>
		</Container>
	);
}

/** What home reads of Pi: whether the reader is present there. */
const INFO = ["info"] as const;

/**
 * The first-login ask at Pi with the login import's card as its second way in, for a reader present there (a guest of
 * a workspace below has none: Pi isn't theirs).
 */
function PiFirstLogin({ importCard }: { readonly importCard: ReactNode }) {
	const held = useWorkspace(PI_WORKSPACE, INFO);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	return info?.present === true ? <FirstLogin importCard={importCard} workspace={info.workspace} /> : null;
}
