// The compatible kind's make form: the server's address and the API it speaks, then its key through Auth's shared
// sign-in form over the kind's own flow (a local server takes any key). The frame's Make is held until the address is
// an http(s) one and the sign-in is done; the name proposed is the address's host. Inert while the frame makes it.

import type { InputOf } from "@earendil-works/pi-roam/v1";
import type { AttemptId, FlowName } from "@earendil-works/pi-roam/v1/auth";
import {
	InputRow,
	type MakeProps,
	PickRow,
	RowList,
	RowNote,
	useMakeState,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm } from "@earendil-works/pi-roam/v1/web/auth";
import { type ComponentType, useState } from "react";
import { isHttpAddress } from "./check-config.ts";
import { COMPATIBLE_APIS, type CompatibleApi, type CompatibleKind } from "./contract.ts";
import { messages } from "./messages.ts";

/** The compatible kind's make form, signing in through `flow` (see the file's head). */
export function compatibleMake(flow: FlowName): ComponentType<MakeProps<InputOf<typeof CompatibleKind>>> {
	return function CompatibleMake({ onState, blocked, prefill }) {
		const { t } = useMessages(messages);
		const [address, setAddress] = useState(prefill?.connection?.baseUrl ?? "");
		const [api, setApi] = useState<CompatibleApi>(prefill?.connection?.api ?? COMPATIBLE_APIS[0]);
		const [done, setDone] = useState<AttemptId | undefined>(undefined);
		const host = hostOf(address.trim());
		useMakeState(onState, () => {
			if (host === undefined) return { kind: "missing", line: t("checkAddress") };
			if (done === undefined) return { kind: "missing", line: t("finishSignIn") };
			return {
				kind: "ready",
				input: { connection: { api, baseUrl: address.trim() }, attempt: done },
				name: host,
			};
		}, [address, api, done, host, t]);
		return (
			<div data-providers-compatible-make={blocked ? "blocked" : ""} inert={blocked}>
				<RowList>
					<InputRow
						data={{ "data-providers-make-address": "" }}
						label={t("address")}
						onChange={setAddress}
						placeholder="http://localhost:11434/v1"
						value={address}
					/>
					<PickRow
						data={{ "data-providers-make-api": api }}
						label={t("api")}
						onPick={setApi}
						presentation="dropdown"
						options={COMPATIBLE_APIS.map((value) => ({ value, label: value }))}
						value={api}
					/>
				</RowList>
				<RowNote>{t("anyKeyHint")}</RowNote>
				<SignInForm
					flow={flow}
					name={t("compatibleName")}
					onDone={setDone}
					onUndone={() => setDone(undefined)}
					press="choices"
				/>
			</div>
		);
	};
}

/** The host of `address` when it is an http(s) address (the server's own check); `undefined` otherwise. */
function hostOf(address: string): string | undefined {
	return isHttpAddress(address) ? new URL(address).host || undefined : undefined;
}
