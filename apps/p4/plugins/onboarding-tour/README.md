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
at the onboarding session, not listed (no tile, not in Switch app). It draws the owner's real Pi as a box, in the Roam start
screen's look (Elanor's tokens, so dark mode follows the theme): Global's grid of grey tiles, one per thing, free
slots empty, then the session's frame inside it, then the project's around the session; what a step is about is
outlined and named as it is in a legend, a thing it is about to add a dashed slot. A card beside the box walks through chapters: Model (sign in to one; Next waits for it; only for an owner without a model, the tour starts at Things otherwise), Things
(provider and defaults, machine, coding tools, AGENTS.md files, skills: each kind's own Settings part, `ThingPart`),
Sessions, Chat, Projects, Plugins. From the session on, the session's chat sits left of the box, the card above
its composer, so its controls stay in sight. While the agent answers, the card steps aside; a step the answer completes (Ask what it can do, Ask again after hiding the tools, Ask the pirate project) moves on by itself once the agent is done. Steps that make something make it for real, with the base's calls: Hide here of
Global's coding tools in the session, a widget the agent makes (a suggestion the person sends), a project at the
session's folder the session moves into, instructions in the project, its Share. What a step is about is lit in the
box. The step is the app's piece (`?app=pi.onboarding-tour.tour/hide`); the project is read from the session's path.
Nothing resets: Restart onboarding gives a new session, the providers stay.
