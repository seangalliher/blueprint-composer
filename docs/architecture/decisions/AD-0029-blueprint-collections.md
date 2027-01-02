---
title: Unified Blueprint Composer collections
status: Accepted
---

# AD-0029 · Unified Blueprint Composer collections

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob d75736d9a5d9d73d86575c8ba70d90a85420b89a
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: A collection holds one process. This limit covers the first slice, not the direction in AD-0124. #230 covers single components and #231 covers whole enterprises.
- Delivery status: In progress
- Dependencies: AD-0027, AD-0028

## First Implementation Slice

One portfolio manages company profiles and processes. A company can operate without an ERP identifier. A reusable company design describes roles and capabilities. Environment bindings remain local. Dynamics 365 is an optional implementation choice.

Use a versioned process pack extension for one business process, its native workflow graph and an exact-version dependency graph of declarative assets. Preserve the existing atomic import, attribution and sanitization boundaries. Rebase step references on copy. Keep company adoptions private and allow a shared collection to be forked without changing its source. Reject unknown, incomplete and cyclic designs. Render an allowlisted app preview from synthetic data only. Imported data cannot execute code, provision a company or publish an app. Older clients reject an unknown extension instead of silently stripping dependencies.

This avoids separate installers and divergent copies of the workflow. The tradeoff is that the first collection format supports one process at a time. Multi-process distribution, connected app deployment and additional ERP adapters require separate decisions.

## Local Studio case review

For the standard manual review draft, bind a collection example to the
current process, blueprint and agent step through the actual draft planner.
Copy only the three validated quantities and fixed synthetic context.
Exclude owner names, source documents, arbitrary case labels and expected
answers. Keep the local comparison separate from the agent output. Invalid
bindings or conflicting expectations must not produce a handoff.

Accept a pasted synthetic structured result only for transient local
inspection. Check its shape and advisory flags, never infer execution,
review quality or business impact. A person must compare the response
with the example. Do not log, persist, publish or send the pasted result.
No new Studio permissions or automatic runs.

## Validation

Exercise the sample through the library and persistent store. Confirm a file can move between workspaces, step mappings survive rebasing, the app preview uses synthetic quantities and company adoption needs no ERP identity. Reject cycles, missing assets, invalid bindings and executable properties.

## Library to desktop handoff (#104)

Keep download and explicit file selection. This works offline and leaves the file
available to review or send to a colleague who has no desktop app. A custom URI
would need OS registration, browser consent, protocol validation, destination
selection and a missing-app fallback. Defer it. Do not register a protocol,
listen for inbound web commands, fetch a URL from a pack or expose the host.

Hash original bytes before decoding. Distinguish an exact pinned library file
from unknown revisions and private derivatives. An optional expected digest
must match before saving. Validation alone does not authenticate an author.
Show package scope, version, rights, destination and host boundaries while
reviewing. Retain the separate canonical digest for portable lineage.

## Checking Studio support (#102)

Keep export, service contract evidence and deployment readiness independent.
An explicit check in the saved portfolio reads the selected sandbox's tool
descriptors and compares fresh creation schemas with the reviewed snapshot.
Send only fixed discovery parameters. Never derive a tool or its arguments
from imported content. Require the same sign-in and environment throughout.
Discard results on navigation or a failed refresh. Do not persist them in
collections or infer maker rights from metadata.

Only workflow, standalone agent and process creation have recognized
management contracts in the reviewed bridge. An inline agent belongs to its
workflow. Studio guidance files do not install skills. Unrecognized app,
managed runtime and skill contracts remain unverified until reviewed and
implemented separately. No collection action creates or publishes assets.

For those four targets, report only fixed categories of evidence from the
reviewed tool names and action enums. Distinguish an explicit delivery verb
from a management surface without one, and from no recognized name. These
are discovery hints. Never infer deployment, availability or permission,
display service-supplied names or invoke a candidate. Contract drift still
invalidates the whole report. Check account and sandbox around each read.

### Inspect delivery inputs (#102)

For each of the four design-only or exportable artifacts, allow one additional
read through the same discover_resources describe_actions path. Use only a
single recognized management surface with a reviewed name and explicit
action enum. Prefer create, install, deploy, then publish. Never call that
action. Keep ambiguous targets and unfamiliar operations at hint level.

Show the action category, count of explicitly required inputs and whether a
definition object or reference is required. Do not expose service strings,
persist schemas or treat an input description as a supported implementation.
Malformed, failed or mismatched responses provide no input evidence. A change
of account or sandbox invalidates the entire check. An empty, ambiguous or
malformed action list cannot establish creation support. Even identical
creation descriptions must declare each required field exactly once and
include it in the object properties.

## App ownership (#102)

A collection can name the role accountable for the app. Keep this optional
and separate from the local process owner and the workflow reviewer. Leave
older collections unassigned. Never infer permissions or populate the field
from the signed-in user. The role travels with the design and is visible
before export. Older strict readers reject the additional property. Clear
the field and reapply to omit it when exchanging with an earlier Alpha.

## Compare a fork with a library update (#19)

Keep the existing source digest scoped to the workflow graph. Compare the
entire validated collection independently before deciding what to adopt.
Verify the base file against the direct parent digest of the local fork.
Use the same collection ID for updates and require a higher revision.
Show overlapping changes at asset granularity, including skill prompts
and app changes that leave the workflow graph unchanged. Normalize remapped
step IDs by graph position. Where a revision retains the original IDs,
use those IDs for bindings even after insertions. Treat reorderings as
graph changes. Keep the three
files separate. This review never applies edits, merges changes, proves
publisher identity or automatically accepts upstream instructions.

## Rehearse the receiving team's decision (#142)

Offer the bundled, unpublished early receipt example separately from the
file comparison. Recognize the reviewed public or bundled invoice starter
in the local source history. Rebuild the change on the sanitized local
copy using the fixed prevention transformation. Require the known review
routes and an unchanged trigger. Preserve the local reviewer, app, skill,
metric, examples and lineage. Show the new trigger, simulated controls
and independent draft before saving. No uploaded update supplies code or
instructions to this transformation.

A deferral or decline is a preference on this device. Key it to the local
design, relevant preview content and offered revision. Keep company data
out of the preference. Only an explicit import can create a separate local
copy. The operating process and connections are never updated here.

### Review support in the selected sandbox (#102, #115)

Keep the collection checklist tied to the current blueprint's step IDs and
kinds. A missing binding needs review. Never infer a replacement by title.
Show separate delivery limits for the workflow, inline review, reusable agent,
app, runtime, instructions and local setup. A service match cannot override a
design-only start or certify permissions.

The optional sandbox check uses unique tool descriptors only. Once requested,
pause new planner reviews while checking, on failure or when workflow creation
is missing or unverified. Allow a new check after correcting the connection.
Other asset checks do not decide workflow eligibility. Keep existing receipt
inspection available. Full validation still runs separately before creation.
