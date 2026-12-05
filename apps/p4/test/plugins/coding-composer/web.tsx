// A composer contributed to the coding app's session parts that only marks that it is mounted, so a page test sees
// when the frame mounts its composer slot (whatever composer the registry picked).

import { defineFacet } from "@earendil-works/p4/v1";
import { CodingSessionParts, type SessionComposerProps } from "@earendil-works/p4/v1/web";

/** Marks the session it is mounted for. */
function MountedComposer({ session }: SessionComposerProps) {
	return <output data-test-composer={session} />;
}

export default defineFacet((_host, self) => {
	self.contribute(CodingSessionParts, [{ slot: "composer", part: "test.composer", Composer: MountedComposer }]);
});
