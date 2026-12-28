---
title: Compare manufacturing shifts separately from ERP observations
status: Proposed
---

# AD-0117 · Manufacturing capacity and evidence

- Human decision owner: Project maintainer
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
