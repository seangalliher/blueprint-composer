---
title: Keep PDF line evidence for human review
status: Proposed
---

# AD-0039 · PDF line review

- Human decision owner: Project maintainer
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
