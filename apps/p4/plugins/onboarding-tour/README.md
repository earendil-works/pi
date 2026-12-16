# Build your Pi (`pi.onboarding-tour`)

A tour of Pi for a new owner who picked "Code with Pi" in onboarding (`pi.onboarding`), after Mario's prototype
`badlogic/pi-build-your-pi`. It needs the onboarding plugin and reads its public `OnboardingPlaces`
(`/v1/onboarding`): the onboarding session and whether the owner was shown around. The onboarding plugin knows
nothing of the tour: without this plugin, no "Show me around" shows.

"Show me around" (a `footer` composer part, under every composer, the start screen's too) links to the tour at the
onboarding session, until the owner goes there once, by the link or on their own: the onboarding session's own
composer draws no link and marks the owner shown around (`OnboardingPlaces.markShown`). Restart onboarding brings it
back.

The tour, "Build your Pi" (`pi.onboarding-tour.tour`, after Mario's prototype `badlogic/pi-build-your-pi`), is an app drawn
at the onboarding session, not listed (no tile, not in Switch app). It draws the owner's real Pi as a box: Global's
frame with a block per thing, named as it is, then the session's frame inside it, then the project's around the
session. A card walks through chapters: Model (sign in to one; Next waits for it), Things
(provider and defaults, machine, coding tools, AGENTS.md files, skills: each kind's own Settings part, `ThingPart`),
Sessions, Chat, Projects, Plugins. From the session on, the session's chat sits beside the box, the card on top of
it, so its controls stay in sight. Steps that make something make it for real, with the base's calls: Hide here of
Global's coding tools in the session, a widget the agent makes (a suggestion the person sends), a project at the
session's folder the session moves into, instructions in the project, its Share. What a step is about is lit in the
box. The step is the app's piece (`?app=pi.onboarding-tour.tour/hide`); the project is read from the session's path.
Nothing resets: Restart onboarding gives a new session, the providers stay.
