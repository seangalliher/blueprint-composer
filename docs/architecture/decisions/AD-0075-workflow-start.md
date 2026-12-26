---
title: Preserve the proposed start of a workflow
status: Proposed
---

# AD-0075 · Preserve the proposed start of a workflow

- Human decision owner: Project maintainer
- Delivery status: Proposed for #132
- Dependencies: AD-0074 and the manual Studio review compiler

## First Implementation Slice

Store a proposed start on the trigger node in each saved diagram revision.
The existing lane identifies the responsible role. No proposal means the
existing manual rehearsal. Connector events, Finance business events,
schedules and agent calls capture business intent independently of the
methods used for later steps. Use business labels only. Never store credentials
or active connection identifiers here. Sharing a design shares these labels.

Copy this intent through the process pack. Show it in the editor and the
authoring proposal. Block Studio review compilation for nonmanual starts
until their target contracts can be verified. Returning to manual requires
an explicit design edit. No new Studio grants or subscriptions.

## Validation

Check input shapes, revision editing, package round trips, unsupported
trigger rejection, manual compatibility and visibility in Studio readiness.
No local evidence proves an active subscription or a callable workflow.
