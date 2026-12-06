// Home's first-login card (target §21, "Home"; the coding app's first-login ask, target §20): while no model provider
// reaches a new session in Pi (`NewSessionModels` at Pi complete and listing none), an owner gets "Sign in to a model
// provider to start" with Sign in, which opens the add dialog over the kinds implementing `ModelProviderV1` in Pi (the
// sign-in is the kind's own make step); anyone else present in Pi gets a line that the owner signs in. It goes once a
// provider reaches the reader. It reads the providers list only, never a provider's models (the picker's hooks follow
// every provider's catalog). A reader inert in Pi (a guest of a workspace below) gets no card: Pi's list isn't theirs
// to read, and they can't sign in there.

import { Button, Card, Heading, Stack, Text } from "@earendil-works/elanor-react";
import { ModelProviderV1, NewSessionModels } from "@earendil-works/p4/v1";
import { AddThing, useHeld, useMe, useMessages, useWatch, useWorkspace } from "@earendil-works/p4/v1/web";
import { useState } from "react";
import { messages } from "./messages.ts";

/** The card while no provider reaches a new session in Pi; nothing otherwise (and while loading). */
export function FirstLogin() {
	const { t } = useMessages(messages);
	const me = useMe();
	const held = useWorkspace();
	const info = useWatch(held.kind === "ready" ? held.ref.info : undefined);
	const pi = info?.present === true ? info.workspace : undefined;
	const list = useHeld(NewSessionModels, pi === undefined ? undefined : { workspace: pi });
	const complete = useWatch(list?.complete);
	const providers = useWatch(list?.providers);
	const [adding, setAdding] = useState(false);
	if (pi === undefined || me === undefined || complete !== true || providers === undefined || providers.length > 0)
		return null;
	if (me.kind !== "person" || !me.owner)
		return (
			<Card data-home-first-login="member">
				<Text>{t("firstLoginMember")}</Text>
			</Card>
		);
	return (
		<Card data-home-first-login="owner">
			<Heading level={2} size={4}>
				{t("firstLogin")}
			</Heading>
			<Text>{t("firstLoginWhy")}</Text>
			<Stack align="start">
				<Button data-home-sign-in="" onClick={() => setAdding(true)}>
					{t("signIn")}
				</Button>
			</Stack>
			{adding ? (
				<AddThing
					kind={ModelProviderV1}
					onAdded={() => setAdding(false)}
					onClose={() => setAdding(false)}
					workspace={pi}
				/>
			) : null}
		</Card>
	);
}
