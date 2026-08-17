# Shiori

This is an agent repo that we build along in the Build an AI Agent course from [thebuildercourse.com](https://thebuildercourse.com).

## What kind of agent is this?

Shiori is a personal follow-through agent — it helps one owner turn intentions into clear commitments and then actually follow through on them.

Telegram is the primary interface. Shiori distinguishes between three kinds of messages:

- **An ordinary question** ("What makes a good proposal?") — it just answers, saving nothing.
- **An implied intention** ("I should send the proposal") — it asks permission before acting.
- **An explicit commitment** ("Remind me to send the proposal") — it clarifies what's missing, then saves it.

A commitment only becomes active once it has a clear definition of done and a check-in time. Saved commitments are listed back through `/status`.

Alongside the Telegram slice, the repo includes a weekly dashboard screen built from sample data — a design prototype showing how a week of follow-through went and what to try next.
