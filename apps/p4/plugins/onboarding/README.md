# Build your Pi

A walk through your real Pi for its owners, opened from Show me around: Global's things (a model provider, This
device, Session defaults, coding tools, AGENTS.md files, skills), a session and its agent, a widget the agent makes, a
project with its own instructions, sharing, and plugins. Your Pi is drawn as a box (Global, the session inside it, its
project around it), and each step's card says what the step is about: a thing is shown big, then moves into its place
in the box, its settings coming in. Every step acts on the real Pi, and Next never moves on by itself. Two tracks:
**coding** (hands-on, all eighteen steps, the session embedded in the card from its first question on, from Home's
and Coding's Show me around, straight in) and **craft** (guided, seven screens ending in Craft an app, picked on the tour's first screen). Each track has its own
session, made in Global when the tour reaches it, and its progress is kept per owner on the server, so the tour picks
up where it was left on any device.

## How it plugs into Home

It builds on Home and Home names none of it: it draws Home's look through Home's component tokens
(`@earendil-works/p4/v1/web/home`: the squares, the hero and building logo, the provider choice, Global's things through
`GlobalThingsOf` and the mark's flight through `MarkFlight`), which time their own motion, its own fades on Elanor's
motion tokens (`motion.ts`), and adds to Home through `HomeParts`: Show me around as the tile beside Coding (a `tile`
part, the owner's only, opening the coding track where the owner left off: on a new Pi it asks for a model provider
first, as Coding does). Its own page contract (`@earendil-works/p4/v1/web/onboarding`) is the
`ShowAround` chip; its contract (`@earendil-works/p4/v1/onboarding`) the app, the tracks and steps, the owner's
progress (`Onboarding`) and its messages.
