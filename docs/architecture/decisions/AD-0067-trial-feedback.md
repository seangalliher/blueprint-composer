---
title: Exchange structured feedback from local invoice trials
status: Accepted
---

# AD-0067 · Share a request for invoice review

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 500abec425a0ca5d8d5f7cda36a57e90108d107e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Proposed for #127
- Dependencies: Local invoice trials and the two supported synthetic price policies

## First Implementation Slice

A reviewer can send a question list with a request to investigate or
revise the synthetic invoice route. Include the expected and simulated
reviewers. Omit policy values, names, notes, acceptance, imported history
and identifiers. The example has just two routes, so the result can imply
the simulated tolerance. Disclose this before download.

The receiving team previews the request alongside a new local simulation.
It can explicitly attach the request to a new trial. Keep the original
request separate from local feedback. Never treat an import as authority,
evidence of a live run, a retest, or an instruction to change a company.

## Validation

Exercise both supported requests, incompatible and extra fields, older
checklists, independent local results, explicit review, dismissal and
attempts to overwrite an open follow-up. Verify a fresh local decision
and owner are required and the source cannot carry an acceptance.
