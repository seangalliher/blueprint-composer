---
title: Compare manufacturing shifts separately from ERP observations
status: Accepted
---

# AD-0117 · Manufacturing capacity and evidence

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob 6cf262a1317b9abd9849c8fe7cd533f9463dfd95
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: The model covers one resource on one day and sets up nothing in the ERP. This limit covers the first slice, not the direction in AD-0124. #229 tracks Supply Chain Management.
- Delivery status: Proposed under #139 and #140
- Dependencies: AD-0082, AD-0088

## First Implementation Slice

Start with the discrete manufacturing template. A portable shift design
contains working intervals for one resource on a representative day and
a required number of minutes. It carries no customer identifiers, observed
values, approval or binding. A recipient reviews the exact design and
chooses a fictional company and site. Rebinding never carries an exception.

Calculate net minutes from nonoverlapping half-open intervals. Compare
the actual intervals, even where two patterns have equal duration.
Treat a shared definition as a dependency of every referencing site.
A dated exception applies only to the reviewed site and exact pattern.
Distinguish expired exceptions, unknown reads and missing prerequisites.
A permission failure is never a deletion or a zero-hour workday.

## Validation

Verify both sites, a shared change, a site exception and its expiry, a
partial read, a denied read, a missing calendar and a repeated comparison.
Check that a file round trip carries only the shift design.

This is a deterministic simulation. Model one resource, one day and no
overtime. Show other dependencies as manual or unsupported. Do not map
these examples to ERP configuration keys, infer scheduling feasibility,
alter the saved template or issue writes. Retain separate gates for real
permission checks, scheduling tests and independently verified captures.

## Compare reported working times against a reusable design

Keep the fictional trials intact. In a separate, temporary review, resolve
two different local company IDs to saved Finance designs in one environment.
Bind each legal entity to a site and assembly station. Require a named shared
calendar, a working date and a reported check date. Re-read the two saved
designs on explicit comparison. Clear results after edits and discard local
inputs on rebinding or a plan change. No observations or decisions travel in
the shift file. Do not access the ERP or publish a template from this panel.

Compare same-day working intervals in local plant time. Normalize order and
adjacent periods. Reject overlap, unknown times, overnight shifts and zero
duration. Missing prerequisites, denied access and incomplete reads cannot
establish an empty day. A site-specific approval reference and date range
apply only to the exact approved intervals. Report the effect on one day
of assembly, without promising a delivery date or certifying scheduling.

## Portable discrete manufacturing design (#140)

Keep the one-day capacity illustration separate. Provide an explicit local
design workflow for a discrete plant. Bind a saved Finance design and map
its site, warehouse, inventory posting, calendar, resource group, journal
and cost references. Reuse the ledger prerequisite check. Derive downstream
blockers from one ordered dependency graph. Require a fresh target check and
an explicit review of the exact portable payload before export.

Only controlled policy choices, the pinned graph and anonymous revision
ancestry travel. Reject arbitrary keys, instructions, duplicate keys or graph
changes. Always clear destination bindings on import. A recipient chooses a
saved company and supplies fresh site references. Check the saved target
and dependencies again before a new revision. Treat local mappings as
planning assumptions. No posting, product import, approval, ERP provisioning
or scheduling is performed. Publish the v1 boundary alongside the workflow.
