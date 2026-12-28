---
title: Attach reported cash spending to an operating review
status: Proposed
---

# AD-0110 · Financial evidence for an operating decision

- Human decision owner: Project maintainer
- Delivery status: Proposed for #118 and #141
- Dependencies: AD-0093, AD-0105, AD-0106, AD-0108

## First Implementation Slice

Owner-reported cash information may arrive after an operating review.
Attach a dated pair of expense records to that exact review. Keep edits
append-only. Resolve the company, process, review and reporting date again
on the server. Do not permit new financial entries on superseded reviews.
A corrected operating reading must get its own cost evidence.

Use reported outlays for a single period only. Do not multiply available
hours by a rate to infer savings. Check cohort, allocations, currency and
volume before showing net change. Keep missing data unknown. Suppress ROI
at zero investment. Preserve the quality outcome beside the comparison.
Store amounts locally outside exports and change plan data.

## Validation

Exercise incomplete records, later corrections, competing edits, historical
cutoffs, cross-company isolation, a zero denominator, a quality regression,
reopening a proposal and disposal without losing the original evidence.
