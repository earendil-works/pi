// Home's About Radius card (target §21, "Home"): why a Pi connects to Radius (reach it from anywhere, sign-in,
// sharing). Static copy only: connecting to Radius from home is not built yet, so the card offers no action.

import { Card, Heading, Text } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** The About Radius card: its copy, no action. */
export function AboutRadius() {
	const { t } = useMessages(messages);
	return (
		<Card data-home-about-radius="">
			<Heading level={2} size={4}>
				{t("aboutRadius")}
			</Heading>
			<Text>{t("aboutRadiusText")}</Text>
		</Card>
	);
}
