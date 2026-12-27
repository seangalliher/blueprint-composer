---
title: Start with a company and preserve its design context
status: Proposed
---

# AD-0098 · Company Home and contextual blueprint adoption

- Human decision owner: Project maintainer
- Delivery status: Proposed for #147, #148 and #129
- Dependencies: Company directory, process adoption, shared library and portfolio routes

## First Implementation Slice

Desktop startup and its browser fallback open Home. Keep existing portfolio
links, the sample organization and direct routes. The portfolio previously
opened the first process in the map before the user chose a task. Home asks
which company to open. Users can also start from shared work, a procedure,
a catalog process or a sample without a company or an ERP connection.

The company is the root of a working view. Group its processes by business
area, then show the goal, people, agent steps and workflow links in context.
The same source can have separate drafts in several companies. Keep the
selection local to the navigation history. Do not silently switch companies
on a stale selection. Return from a drawing to the selected process.

Reuse the existing version-checked adoption transaction. Let users enter
from the library or the company. Show the target, source, local matches and
required review. A company draft has independent steps. Never inherit a
deployment, an approval or an environment binding. No new remote operations.

## Direction

Treat the company as a business information model. As in a building project,
one object can appear in several views. Keep authoritative identifiers and
scoped revisions, with independent lifecycle states for related objects.
#148 tracks the deeper design, simulation, build, operation and improvement
views. A link alone cannot establish deployment or operational performance.
The optional 3D study remains separate.

## Validation

Test a clean start, two company drafts from one blueprint, a cancelled
adoption, duplicate prevention, return navigation and reopening. Exercise
keyboard, narrow layouts, recovery and the packaged desktop launch. Track
functional owner feedback separately from automated checks.
