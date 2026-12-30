---
title: Compare repeated measurements with one performance baseline
status: Proposed
---

# AD-0104 · Invoice follow-up periods

- Human decision owner: Project maintainer
- Delivery status: Proposed for #118 and #141
- Dependencies: AD-0085, AD-0093

## First Implementation Slice

Keep the original two-period input compatible. Extend the local preview
and CLI with optional dated follow-ups. Every period uses the same baseline,
cohort, measurement rules and operating revision. Require the complete list
of sites and explicit comparability flags each time. Missing readings remain
unknown. Do not carry reference readings or cash assumptions forward.
Reject overlaps and changes of identity. Keep earlier breaches and corrected
versions visible even when later results improve.

This is a review of supplied totals only. No automatic deployment, saved
company change, verified operating claim or cumulative ROI follows from it.

Keep comparison concerns on the individual review. A reviewer can identify
changes in case mix, definitions, seasonality, adoption or other releases.
Any concern excludes that reading from impact estimates, including the
target, peer and spending calculations. Reject contradictory confirmation.
Older unconfirmed reviews keep their generic warning.

## Validation

Exercise missing readings, reordered and duplicate sites, changing versions,
corrections and incompatible dates. Check period selection and rework warnings
at narrow and wide widths, through the keyboard and with the CLI.
