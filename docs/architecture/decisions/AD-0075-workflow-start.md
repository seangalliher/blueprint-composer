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

## Source guidance

Use local rules to identify candidate starts from intake evidence. A
recommendation has no authority to modify a diagram, grant permissions
or choose environment values. Show the source location and reason. On
agreement, only the trigger kind can be filled. Keep a person in control
of each label. Treat catalog suggestions as hypotheses.

Studio discovery identified SubscribeOnABusinessEvent as a webhook on
shared_dynamicsax. Instance, category and business event are required
dynamic values. The connector also offers a legal entity list. Require
explicit company scope even though the connector schema makes it optional.
Resolve identifiers from the target before delivery. The same connector
exposes GetItems and InvokeMCP, so classify downstream access by operation.

## Validation

Check input shapes, revision editing, package round trips, unsupported
trigger rejection, manual compatibility and visibility in Studio readiness.
No local evidence proves an active subscription or a callable workflow.
