# Build your Pi

A walk through your real Pi for its owners, opened from Show me around: Global's things (a model provider, This
device, Session defaults, coding tools, AGENTS.md files, skills), a session and its agent, a widget the agent makes, a
project with its own instructions, sharing, and plugins. Your Pi is drawn as a box (Global, the session inside it, its
project around it), and each step's card says what the step is about: a thing is shown big, then moves into its place
in the box, its settings coming in. Every step acts on the real Pi, and Next never moves on by itself. Two tracks:
**coding** (hands-on, all seventeen steps, the session embedded in the card from its first question on, from Coding's
Show me around) and **craft** (guided, six screens ending in Craft an app, from Craft an app's). Each track has its own
session, made in Global when the tour reaches it, and its progress is kept per owner on the server, so the tour picks
up where it was left on any device. **Start over** archives the track's session (Restore in Coding brings it back) and
forgets its progress; everything added to Global stays.

## How it plugs into Home

It builds on Home and Home names none of it: it draws Home's look through Home's component tokens
(`@earendil-works/p4/v1/web/home`: the squares, the hero and building logo, the provider choice, Global's things through
`GlobalThingsOf` and the mark's flight through `MarkFlight`), keeping its own the few rules it shares with Home (the
timings it moves to, `motion.ts`; a provider kind's mark, `mark-type.ts`; the model a new session takes while none is
chosen, `steps/defaults.tsx`), and adds to Home through `HomeParts`: Show me around under the returning Home's
welcome (a `welcome` part) and the craft track as Craft an app's first tap on a new Pi (a `craft` part, `craft-way.tsx`,
while the owner's onboarding lists no craft track). Its own page contract (`@earendil-works/p4/v1/web/onboarding`) is
the `ShowAround` chip; its contract (`@earendil-works/p4/v1/onboarding`) the app, the tracks and steps, the owner's
progress (`Onboarding`) and its messages.
