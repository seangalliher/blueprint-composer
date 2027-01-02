---
title: Pin portable company objects separately from local revisions
status: Accepted
---

# AD-0114 · Company model identity and compatibility

- Human decision owner: Project maintainer
- Decision status: Accepted by Sean Galliher (project owner) on 2027-01-01
- Reviewed revision: commit 3cea8fd3c15657fafce89b0a1c8df418d9daa712, file blob dc37e863e35266ca1a144d05ef4bb04c3eae5950
- Reason: Accepted as direction, together with the other proposed decisions that fit AD-0124. Acceptance does not verify delivery or authorize access, live writes, publishing or production use.
- Recorded by: an AI coding assistant that reviewed each proposed decision against AD-0124, on the project owner's explicit instruction to accept them as a set.
- Acceptance note: AD-0124 also names enterprise and component blueprints. #231 and #230 track them. A business area is a floor and a process is a room.
- Delivery status: Proposed for #150, #152 and #154
- Dependencies: AD-0109, AD-0028

## First Implementation Slice

Use a small versioned manifest alongside the existing process packs.
Resolve from explicitly supplied files without network requests. Validate
the complete dependency graph and public reuse rights before projecting
the model. Bind each collection by canonical digest, pack and collection
revision. Bind object IDs to explicit slots and node IDs. An object may
be used more than once. Never merge assets on label similarity.

Use source ID, source revision, canonical digest and object ID in public
references. Maintain local instance identity in a separate private file.
Treat old revisions as immutable and reject ambiguous route lookups. An
approval definition conveys no actual approval. The public format carries
only illustrative evidence. Operational evidence stays in its own store.

## Validation

Round trip duplicate labels in different companies, a shared agent,
renames, historic versions and retirements. Reject unknown formats,
missing objects, cycles, private bindings, mismatched digests or rights
and broken approval links. Exercise the validator on the public invoice
collection and the existing local sample as distinct sources.

## Shared model and visualization architecture · #151

The shared GitHub Blueprint Library contains versioned company blueprints. Resolve a selected blueprint into a Business Information Model. A common read-only visualization engine projects that model into the enterprise tree, process diagrams and optional 3D scene. An enterprise may contain many independently tailored company instances of one blueprint.

| Experience | Purpose | Authority |
| --- | --- | --- |
| ComposerBlueprints.com | Explore a model, review illustrative costs, try scenarios and select components | Public blueprint data and hypothetical inputs only |
| Company Composer | Design, tailor, simulate, deploy, operate and improve the model | Private local revisions, environment bindings and independently verified results |

Carry source identity, version, selected component IDs and dependency closure through the handoff. Show required dependencies and review changes before creating a local revision. Never send tenant data, saved scenarios, credentials or live evidence back to the library. A contribution is a separate deliberate export and review.

Keep commands and environment access in the host application. The renderer consumes the same model projection and emits selection intents. It cannot authorize deployment. An operating model can also originate from a blank design or authorized discovery. Preserve the same relationships regardless of its source. The concept site is separate from the library.

Acceptance requires both hosts to resolve the same public fixture with matching IDs, topology and selection. A private copy must allow changes without affecting the source. A business area is a floor and a process is a room in both representations. This is the target architecture, not a claim that the two hosts already share a renderer.
