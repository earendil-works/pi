# Session runner

Runs each session's worker, the process its agents live in, as a process of its own on the machine Pi's server runs
on: started when the session is first used, stopped once it has been idle a while, started again after a lost link.
Nothing here for agents or people to call; this doc says when a session's worker runs and why it may stop.

## What it adds

- **The local runner** (the base's `WorkerRunners`, on the server): forks one process per session, its files in
  `<data directory>/workers/<session id>`, one operation at a time per session (a start waits for the previous
  worker's exit). Plugin applies reach running workers through it: it ships each reload to them.
- **The idle stop** (on each session's worker): the worker closes itself once it has had no references, calls, jobs
  or lingering objects, and nothing counted busy, for its idle time (5 minutes); the next use of the session starts it
  again.

## Rules

- A start not ready within 60 seconds is killed and fails.
- A crash of a worker fails the session; it recovers by itself after a backoff (1 second, doubling with each failure
  within the hour, up to 10 minutes), or at once on a retry or a plugin apply. A stop suspends it until a retry.
- When Pi's code on disk changed since the server started (an update without a restart), a new worker can't speak with
  it: it exits at once, and the session says that Pi needs a restart. Sessions already running go on.
- A lost link is no crash: when either side's heartbeat closes the link (the worker or the server stalled), the worker
  gets 5 seconds to exit, then is killed, and the session's next use forks a new one. A second lost link within a
  minute of that recovery fails the session ("lost its link ... again within 60 s of the last"), which recovers after
  the same backoff, so a worker that loses every link does not restart in a tight loop.
- Each worker runs in a process group of its own, killed as one at its end; the tools' programs get groups of their
  own, which the worker kills itself.
- The server's close, and a reload of this plugin, stop every worker, starting or running; a new runner starts workers
  only after the old one closed, so two workers of one session never run side by side.
- Each worker's plugin failures are reported by its process, so the owner's plugin list (`pi.control`) shows them.

## More

`pi:target-api` ("Plugins": the base's required plugins, `pi.runner` among them), `pi:sessions` ("Reaching the
worker"). Related plugins: `pi.sessions` (the session workspace), `pi.control` (applies, the Plugins page).
