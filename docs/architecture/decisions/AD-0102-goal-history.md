---
title: Trace company goal changes through pinned process designs
status: Proposed
---

# AD-0102 · Compare saved goal revisions and linked responsibilities

- Human decision owner: Project maintainer
- Delivery status: Proposed for #141 and #118
- Dependencies: Company models, process revisions and blueprint revisions

## First Implementation Slice

Compare two saved company goal revisions by stable object identities.
Preserve the company label and UTC save time alongside new model saves.
Earlier rows have unknown save metadata. A save does not establish
when a change took effect or whether the company met a target.

Resolve linked process and blueprint versions on the server. Require
current company membership and verify the pinned revision hashes. Return
only the design fields needed to compare responsibilities, agent steps
and workflow links. Never fetch a replacement version or send connection
URLs, instructions or evidence text. An unavailable design cannot prove
a workflow or agent was removed.

## Trace supporting work in a comparison

Follow a key result through each linked capability to its pinned process,
or trace a process assignment back through that capability to the objectives
and targets it supports. Resolve each side independently using the saved IDs.
Do not infer links by name or show today's design in a gap. A change to a
target does not count as a change to the process. Expand the supporting
work on demand even when unchanged rows are hidden. This is a design trace
and provides no evidence of realized benefit.

## Validation

Exercise two companies, multiple objectives with identical titles, renamed
processes and capabilities, role and target changes, removed links, missing
history, restart, comparison direction, narrow screens and keyboard use.
