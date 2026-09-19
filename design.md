# Shiori weekly dashboard design direction

## Purpose

The weekly dashboard helps one person understand how they followed through during a sample week and what they could try next. It should answer four questions in order:

1. What did I intend to do?
2. What actually happened?
3. What might those outcomes suggest?
4. What could I try next?

The dashboard is a high-fidelity design prototype. It reads only `sample-week.json`, does not connect to live Supabase data, and is not a chat interface.

## Core design principles

### Evidence before advice

Recorded commitments and outcomes appear before any interpretation. A user should be able to inspect the evidence without accepting Shiori's interpretation of it.

### Clear authorship

The interface must make the source of each statement obvious:

- **Your commitments** are actions the user chose.
- **Recorded outcomes** are self-reported facts from the fixture.
- **Shiori's observation** is a possible pattern, not a conclusion.
- **Try next week** is an optional experiment, not an instruction.

### Honest uncertainty

One week of sample data cannot support a reliable behavioural conclusion. Inferences always include their evidence and limitation. When evidence is insufficient, the interface says so directly.

### Calm focus

The page should feel easy to scan without turning a person's week into a performance score. Use hierarchy, whitespace, and typography before containers, colour, or decoration.

### Useful restraint

Every visible element should help the user understand an outcome, inspect evidence, or consider a next step. Remove charts, controls, labels, and decoration that do not serve one of those purposes.

---

## Visual direction: Weekly Field Notes

Shiori should feel like a contemporary field journal: observant, evidence-first, warm, and quietly encouraging. The design should feel crafted and editorial rather than like a generic analytics product or a clinical productivity tool.

### Visual character

- Warm paper-like canvas rather than pure white.
- Deep ink-blue text rather than black.
- Marigold as the primary accent.
- Muted green, amber, and red reserved for outcome meaning.
- Expressive editorial typography for major headings.
- Highly readable sans-serif typography for data and body copy.
- A strong grid, generous spacing, fine rules, and clearly named sections.
- Small labels and annotation-like markers used only where they clarify provenance or status.
- A compact product shell may use a dark section rail to keep the weekly review, commitment evidence, and reflection easy to locate.

### Avoid

- A grid of identical floating cards with equal visual weight.
- Glass effects, gradients, glows, and heavy shadows.
- Excessive rounded corners or pill-shaped containers.
- Large decorative charts for seven commitments.
- Gamified scores, streaks, trophies, or judgmental progress language.
- AI sparkle icons or visual effects that make inferences appear magical.
- Dense, multi-level navigation, filters, or controls that do not support the weekly review. A lightweight section rail is acceptable when it contains only direct links to the review, commitments, and reflection.

---

## Colour system

Use colour sparingly. Every status must also have a text label and a distinct icon or marker.

| Role | Suggested value | Use |
| --- | --- | --- |
| Paper | `#F6F1E7` | Page background |
| Surface | `#FFFCF5` | Limited raised or highlighted areas |
| Ink | `#182231` | Primary text and rules |
| Muted ink | `#62645F` | Supporting copy and metadata |
| Marigold | `#D99A1D` | Primary accent, section marker, selected emphasis |
| Done | `#2F6B52` | Done status marker |
| Snoozed | `#966714` | Snoozed status marker |
| Not completed | `#963F3B` | Not-completed status marker |
| Fine rule | `#D7D0C3` | Dividers and boundaries |

Marigold should usually appear as a border, marker, or soft background with ink text. Do not use it for small text unless the contrast is verified. Status colours should occupy little visual area so the page remains calm.

## Typography

Use two complementary type roles:

- **Editorial display:** a humanist serif or similarly expressive face for the page title and summary headline.
- **Interface sans:** a neutral, highly legible sans-serif for labels, body copy, dates, outcomes, and controls.

Recommended scale:

| Role | Desktop | Mobile | Notes |
| --- | --- | --- | --- |
| Page title | 48–56 px | 36–42 px | Compact line height; no more than two lines |
| Summary headline | 30–36 px | 26–30 px | The main takeaway for the week |
| Section heading | 20–24 px | 19–22 px | Clear but subordinate to the summary |
| Commitment title | 16–18 px | 16–18 px | Medium or semibold weight |
| Body | 16–18 px | 16 px | At least 1.5 line height |
| Label and metadata | 12–14 px | 12–14 px | Do not shrink below 12 px |

Use sentence case. Reserve uppercase for short provenance labels such as `SAMPLE DATA`, `RECORDED OUTCOME`, and `INFERENCE`. Avoid long passages in uppercase.

## Spacing, grid, and surfaces

- Use an 8 px base spacing unit.
- Keep the page content within a maximum width of approximately 1200 px.
- Use 24 px page gutters on mobile, 40 px on tablet, and 64 px on wide desktop screens.
- Use 20–32 px gaps between panels in the compact desktop dashboard. Use 48–64 px spacing when major sections shift into a single editorial flow on mobile.
- Use 24–32 px internal spacing within grouped content.
- Use fine horizontal rules to establish rhythm and sequence.
- Use a small number of bordered panels to separate reported evidence from interpretation and choice. The summary and commitment history may each use a surface; do not turn every metric or row into a separate card.
- Give the possible pattern and next experiment distinct treatments so their authorship is immediately clear. Use marigold for the possible pattern and deep ink for the optional experiment.
- Keep corner radii modest, approximately 8–12 px, and do not round every element.
- Shadows should be absent or nearly imperceptible.

---

## Information architecture

The page follows the user's reasoning process. Facts come first; interpretation and suggestions come later.

### 1. Page header

Show:

- Shiori wordmark or product name.
- Eyebrow: `Weekly review`.
- Page title: `Your week with Shiori`.
- Week label from `week.label`.
- A prominent `Sample data` marker when `isSampleData` is true.
- The reporting note: `Outcomes are self-reported by the participant.`

The sample marker must be visible without scrolling. It is a trust signal, not secondary metadata.

### 2. Weekly result

Lead with `summary.headline` as the page's primary takeaway. Directly below it, show the three outcome counts:

- Done: `summary.done`
- Snoozed: `summary.snoozed`
- Not completed: `summary.notCompleted`

Present these as a compact outcome strip or typographic summary rather than three large cards. Include the total as context. A thin segmented bar may supplement the numbers, but it must not replace labels or counts.

Do not label the result as a score, success rate, or productivity rating. The intended tone is descriptive rather than evaluative.

### 3. Commitment history

Title this section `Your commitments`. It is the main body of evidence and should receive the most space.

Each commitment row shows:

- Outcome icon and text label.
- Commitment title.
- Definition of done, introduced with `Done meant:`.
- Check-in date and time.
- Outcome-specific detail when available:
  - Done: completion time.
  - Snoozed: the new check-in time.
  - Not completed: the supplied note.

Rows should be separated by rules, not individual floating cards. Keep each title close to its definition of done so the user can compare intention and outcome in one glance.

Default ordering follows the fixture's chronology. Do not group by outcome because that would obscure the shape of the week.

### 4. How Shiori helped

Use the heading `How Shiori helped`. Present `howShioriHelped` as a brief factual explanation of Shiori's role.

This section describes product support, not behavioural analysis. It should not use the inference treatment or imply that Shiori caused the outcomes.

### 5. Possible pattern

Use the visible provenance label `INFERENCE` and the heading `A possible pattern`.

Show, in order:

1. `possiblePattern.statement`
2. The supporting items from `possiblePattern.evidence`
3. `possiblePattern.caveat`

Visually distinguish this section from recorded outcomes with a marigold side rule, annotation marker, or lightly tinted surface. Do not use a celebratory icon, certainty percentage, or authoritative chart.

The evidence should be readable without expanding or hovering. The caveat should remain visible and should not be reduced to a tooltip.

### 6. Next experiment

Use the provenance label `SHIORI SUGGESTS` and the heading `Try next week`.

Show:

- `nextExperiment.title`
- `nextExperiment.description`
- Duration derived from `nextExperiment.durationDays`

Phrase the introduction as an option: `One experiment you could try`. Do not use commands such as `You should` or `Do this next`.

For Build Day 1, the user may choose `Try next week` or `Not now` as a prototype-only interaction. The choice must be explicit, reversible, and limited to the current screen. Always state that Shiori will not save, schedule, or change reminders from this dashboard. Do not persist the choice or imply that the experiment has been activated.

---

## Content and voice

Shiori's voice is observant, plain-spoken, and non-judgmental.

### Use

- `You followed through on 4 of 7 commitments.`
- `A possible pattern`
- `The sample suggests...`
- `One experiment you could try`
- `Not enough data yet`

### Avoid

- `You only completed 4 commitments.`
- `Your productivity score is 57%.`
- `Shiori discovered your optimal routine.`
- `You failed to complete...`
- `Fix your week by...`

Keep sentences short and literal. Do not over-celebrate completed work or dramatize incomplete work. Preserve the distinction between what happened and what it might mean.

## Status treatment

Use a consistent combination of icon, word, and colour:

| Outcome | Label | Marker | Tone |
| --- | --- | --- | --- |
| `done` | Done | Check mark in a circle | Calm green |
| `snoozed` | Snoozed | Clock or right-facing pause marker | Muted amber |
| `not_completed` | Not completed | Short horizontal mark or open circle | Muted red |

Avoid using a cross icon for `not_completed`; it can read as error or blame. Status labels should appear beside the marker, not only in a legend.

---

## Responsive behaviour

### Desktop

- Use a compact product shell with a narrow section rail and a wide content area.
- Place reported outcomes and commitment history in a wider left column. Place the possible pattern and next experiment in a narrower right column.
- Keep the left evidence column visually dominant. The outcome summary and commitment details must be understandable without reading the right column.
- In the document order, render the evidence column before the interpretation column so assistive technology and the mobile layout preserve the sequence: result, history, help, inference, experiment.

### Mobile

- Use a focused single-column flow.
- Preserve the same section order as desktop.
- Stack outcome counts in one compact row when space permits; otherwise use a clean two-row layout.
- Keep status, title, and essential timing visible without horizontal scrolling.
- Allow commitment metadata to wrap naturally rather than compressing type.
- Do not hide evidence, caveats, or reporting notes behind accordions.

### Breakpoint principle

Change the composition when content becomes difficult to read, not to target a specific device name. A practical transition is around 760–840 px, but implementation should respond to actual content width.

---

## Empty and insufficient-data state

When the fixture contains no commitments or too little evidence for a useful weekly view, replace the normal analysis with an honest empty state.

Use the supplied content:

- Title: `Not enough data for a weekly view yet`
- Message: `Add and complete a few commitments to see outcomes, possible patterns, and a suggested experiment.`

Rules:

- Retain the page header, week context, and sample-data label.
- Do not render zero-filled charts or empty outcome cards as though analysis occurred.
- Do not invent a pattern or experiment.
- Explain what is missing in plain language.
- If the interface offers a next step, direct the user back to creating and completing commitments through the supported Telegram flow. Do not introduce an unsupported dashboard form.

## Data and content mapping

| Interface element | Fixture source |
| --- | --- |
| Sample marker | `isSampleData` |
| Owner context | `owner` |
| Week heading | `week.label` |
| Reporting disclosure | `reportingNote` |
| Main headline | `summary.headline` |
| Outcome counts | `summary.total`, `done`, `snoozed`, `notCompleted` |
| Product explanation | `howShioriHelped` |
| Inference | `possiblePattern` |
| Suggested experiment | `nextExperiment` |
| History rows | `commitments[]` |
| Empty-state copy | `emptyState` |

Do not calculate or display new behavioural claims that are absent from the fixture. Derived presentation values, such as a segmented proportion bar or formatted date, are acceptable when they do not change the meaning of the data.

---

## Accessibility

- Meet WCAG AA contrast for text, icons, rules, and controls.
- Use semantic headings in a logical sequence.
- Represent commitment history as a semantic list.
- Provide accessible names for status icons; decorative icons should be hidden from assistive technology.
- Never use colour as the only carrier of meaning.
- Keep body text at least 16 px and touch targets at least 44 by 44 px where controls exist.
- Use visible keyboard focus states.
- Format dates and times in a readable, locale-aware way while preserving the fixture's timezone meaning.
- Respect reduced-motion preferences. Motion, if any, should be limited to brief, non-essential entrance transitions.
- Do not rely on hover for evidence, caveats, or definitions.

## Interaction principles

The Build Day 1 dashboard is primarily a reading experience.

- Do not add chat input, inline editing, filters, or live data controls.
- Offer two experiment choices: `Try next week` and `Not now`.
- After either choice, show a plain-language confirmation and a `Change my choice` control.
- Keep the choice in the current screen only. Do not write it to the fixture, browser storage, or a remote service.
- State beside the controls that the screen is a prototype and nothing will be accepted, scheduled, or saved.
- Links and controls must describe their result precisely.
- The experiment choice must remain explicit and reversible.
- Preserve user agency in labels and copy; Shiori observes and proposes, while the user decides.

## Component guidance

The implementation may use components, but the page should not look like a component gallery. Likely building blocks are:

- `PageHeader`
- `SampleDataLabel`
- `WeeklySummary`
- `OutcomeStrip`
- `CommitmentHistory`
- `CommitmentRow`
- `ShioriHelped`
- `InferencePanel`
- `ExperimentPanel`
- `EmptyState`

Components should share type, spacing, rule, and status tokens. Only `InferencePanel` and `ExperimentPanel` need visibly distinct provenance treatments.

---

## Acceptance checklist

The dashboard is ready when:

- The user can identify the week's result within ten seconds.
- `Sample data` is visible before scrolling.
- The self-reported nature of outcomes is stated clearly.
- Done, snoozed, and not-completed counts and histories are easy to compare.
- User commitments are visually distinct from Shiori's interpretation and suggestion.
- The inference includes both supporting evidence and its caveat.
- The next experiment reads as optional.
- The user can choose `Try next week` or `Not now`, see what that choice means, and reverse it.
- The experiment controls state that no choice is saved or scheduled.
- No visual treatment presents uncertainty as fact.
- The layout works at phone and desktop widths without hidden essential content.
- Every status remains understandable without colour.
- The empty state does not fabricate analysis.
- The implementation reads only `sample-week.json` and does not imply a live product connection.

## Final design test

Before shipping, scan the page in this order:

1. Can I tell what week and data source I am looking at?
2. Can I understand what happened without reading Shiori's interpretation?
3. Can I see exactly what evidence supports the possible pattern?
4. Can I tell that the next experiment is optional?
5. Does the page feel calm and useful rather than evaluative or crowded?

If any answer is no, simplify the presentation or strengthen the relevant distinction before adding more visual detail.
