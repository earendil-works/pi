// A page registry read as a hold is (`useRegistryHold`): `useRegistry`, which answers `undefined` for good where its
// plugin serves another version, isn't installed or is off, with the words for that (`plugin-wait.ts`). Browser only,
// exported from `/v1/web`.

import { useHost, useRegistry } from "@earendil-works/chord/react";
import { useEffect, useMemo, useState } from "react";
import { useErrorText } from "../../../things/texts.ts";
import { BACKGROUND_CONTEXT, type ChordError, isChordError, type Registry } from "../index.ts";
import { LOADING } from "./held.ts";
import { pluginWaitOf } from "./plugin-wait.ts";

/** A registry's answer: loading, failed in the reader's words (`plugin-wait.ts`), or ready with its composed value. */
export type RegistryHold<V> =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly value: V };

/**
 * Registry `R`'s composed value for a place that shows nothing without it: `failed` says why it isn't coming. A place
 * that only adds what there is reads `useRegistry`.
 */
export function useRegistryHold<C, V>(R: Registry<C, V>): RegistryHold<V> {
	const host = useHost();
	// Followed by `useRegistry`, read here: a usable registry may have `undefined` as its value.
	useRegistry(R);
	const usable = host.usableRegistry(R);
	const value = usable?.value;
	const errorText = useErrorText();
	const missing = usable === undefined;
	const [why, setWhy] = useState<{ readonly R: unknown; readonly error: ChordError }>();
	useEffect(() => {
		if (!missing) return;
		let ended = false;
		// Why it isn't usable now: Chord says it by refusing a wait, here one of no time.
		const ask = () =>
			void host.registry(R, BACKGROUND_CONTEXT, { readyTimeout: 1 }).catch((error: unknown) => {
				if (!ended && isChordError(error)) setWhy({ R, error });
			});
		const unfollow = pluginWaitOf(host).follow(R.name, ask);
		ask();
		return () => {
			ended = true;
			unfollow();
		};
	}, [host, R, missing]);
	const message = missing && why?.R === R ? pluginWaitOf(host).said(R.name, why.error) : undefined;
	const words = message === undefined ? undefined : errorText({ details: { message } });
	return useMemo(() => {
		// A usable registry's value is `V`, whatever it is.
		if (!missing) return { kind: "ready", value: value as V };
		return words === undefined ? LOADING : { kind: "failed", error: words };
	}, [missing, value, words]);
}
