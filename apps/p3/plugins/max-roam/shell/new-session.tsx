// The new-session screen, ported from p2 Elanor's plugins/chat/web.tsx (`NewSessionPane`) as a presentational
// component.
// PORT: p2 data (useOwner, Sessions' defaultCwd, Models, the choices store) is replaced by props: `folder` is the
// field's value, `onFolderChange` its change; the read-only "No session open" empty state and the "Sign in to a model
// provider" notice (both p2-data-driven) are dropped. PORT: p2 Elanor arranges the screen in its chat main as
// `<ChatView><NewSessionPane/>{dock}</ChatView>` — here the pane renders that frame itself, with `children` as the
// composer the wiring docks below, so the structure and classes stay as p2 Elanor places them.

import { Field, Input, Stack } from "@earendil-works/elanor-react";
import type { ReactNode } from "react";
import styles from "../chat/chat.module.css";
import { ChatView } from "../chat/chat-view.tsx";

/**
 * The new-session screen: where the session will work. What to say goes into the composer below (`children`), the
 * same one every conversation has; Send opens the session.
 */
export function NewSessionPane({
	folder,
	onFolderChange,
	children,
}: {
	folder: string;
	onFolderChange: (folder: string) => void;
	children?: ReactNode;
}) {
	return (
		<ChatView>
			<div className={styles.start}>
				<div className={styles.column}>
					<Stack gap="large" align="stretch">
						<Field.Root>
							<Field.Label>Working directory</Field.Label>
							<Input value={folder} onValueChange={onFolderChange} placeholder="~" />
						</Field.Root>
					</Stack>
				</div>
			</div>
			{children}
		</ChatView>
	);
}
