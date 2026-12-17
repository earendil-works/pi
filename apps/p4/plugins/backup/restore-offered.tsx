// Whether a restore is offered (`RestoreOffered`, contract.web.ts): its children, only to Pi's owner while the Pi is
// new, asked as the restore asks it (`useIsNew`); nothing to anyone else, once the Pi is in use, while it is read, or
// when a read fails (the restore itself says why).

import { idOf, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import { useAction, useMe, useThing, useThings, useWorkspace } from "@earendil-works/p4/v1/web";
import type { ReactNode } from "react";
import { BackupKind } from "./contract.ts";
import { useIsNew } from "./restore-card.tsx";

/** `children` while a restore is offered (see the file's head). */
export function RestoreOfferedView({ children }: { readonly children: ReactNode }) {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	// Held for an owner only: anyone else holds nothing.
	const hold = useWorkspace(owner ? PI_WORKSPACE : undefined, INFO);
	if (!owner || hold.kind !== "ready" || !hold.held.data.info.present) return null;
	return <InPi pi={hold.held.data.info.workspace}>{children}</InPi>;
}

/** What it reads of Pi: its info (its id, once present). */
const INFO = ["info"] as const;

/** `children` while Pi `pi`'s backup thing says the Pi is new. */
function InPi({ pi, children }: { readonly pi: WorkspaceId; readonly children: ReactNode }) {
	const listed = useThings(pi, { kind: BackupKind });
	const row = listed.kind === "ready" ? listed.rows[0] : undefined;
	const hold = useThing(BackupKind, pi, row === undefined ? undefined : idOf(BackupKind, row), NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const isNew = useIsNew(held?.can.manage, useAction(held));
	return isNew === true ? children : null;
}

/** What it reads of the backup thing: nothing (`isNew` is a call). */
const NO_READ = [] as const;
