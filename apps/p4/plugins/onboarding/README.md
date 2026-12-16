# Onboarding

A new owner's first steps, two paths:

- **Code with Pi**: the coding app in Pi, as always. The session "Onboarding" is made in Pi beside the owner's other
  sessions. Whether the owner went there once is recorded (`OnboardingPlaces.markShown`): the tour plugin
  (`pi.onboarding-tour`, "Build your Pi") offers "Show me around" until then. Restart onboarding, under the paths once
  the session exists, archives it and starts over: the next Code with Pi makes a new one, and the owner counts as not
  shown around again (`OnboardingPlaces.restart`).
- **Build an app**: the place "App building" (`pi.onboarding.build`, made only by this plugin's server), which opens
  with the app building guide (`pi.onboarding.app`): a top-level app of its own, a Home tile and in Switch app, the
  main chat area alone, no rail; the coding app's `StartComposer` there, then the session it made in the coding app's
  `SessionFrame`. Opened from home, the guide goes to the owner's app building place.

A path's workspace (the onboarding session, the app building place) is made on its first Start
(`OnboardingPlaces.open`, owner only) and recorded (`PlacesStore`); one archived or removed is made anew. What
onboarding adds to the app building path (instructions, tools) goes in its place, so it reaches only that path's
sessions, never the owner's other ones.

The coding app's rail lists every place in Pi, the app building place too: as for any place with an app of its own,
its row shows the guide's icon ("Opens in Build an app") and a tap leaves the coding app for the guide.

`OnboardingPlaces` (`/v1/onboarding`) is public, for the tour plugin: the onboarding session, whether the owner was
shown around, `markShown`. This plugin knows nothing of the tour. `OnboardingPaths` (`/v1/web/onboarding`) draws both
paths for Pi's owner. Home draws it for now, until a launcher of its own
replaces Home.
