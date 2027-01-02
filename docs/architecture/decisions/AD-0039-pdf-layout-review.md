---
title: Keep PDF line evidence for human review
status: Accepted
---

# AD-0039 · PDF line review

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob bcc951f88494019a6e5ec90ba12a598c6a66191e
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Delivery status: Local PDF import and review under #9
- Dependencies: AD-0037 and human passage correction

## Decision

Keep the observed gap, indentation, relative size and font comparison
between a list item and its following line. Use relative measurements so
reviewers can compare layouts across page sizes. Distinguish a paragraph
break introduced by layout from a continuation candidate. A candidate
still has to pass the text parser's checks. Identical typography cannot
determine intent. Display the ambiguity and let a person choose.

## First Implementation Slice

Record only an unambiguous adjacent pair from the same page, excluding
converted table rows, repeated pairs, new list items and unsupported
measurements. Validate the page and line offsets and paragraph break
against the original text. Retain the data locally for source inspection.
Where a long paragraph skews the wrap width, a measured hanging indent
can supply the same alignment signal as indentation in text. Require
matching typography, a continuous line and lowercase continuation. Keep
the usual length, punctuation, code and heading checks. Observations never
authorize execution or become model instructions. Older records work without observations.

## Validation

Test same-font headings, an indented continuation, outdents, altered
locations, paragraph breaks, saved evidence and editing with a keyboard.
