// A composer replacing the transcript plugin's (`Components`, `replaces`) that only marks that it is mounted, so a page
// test sees when the frame mounts its composer (whichever composer `Components` has).

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import { SessionComposer, type SessionComposerProps } from "@earendil-works/pi-roam/v1/web/transcript";

/** Marks the session it is mounted for. */
function MountedComposer({ session }: SessionComposerProps) {
	return <output data-test-composer={session} />;
}

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(SessionComposer, MountedComposer, { replaces: true })]);
});
