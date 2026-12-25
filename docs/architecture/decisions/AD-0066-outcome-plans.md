---
title: Start a local change plan from a reviewed outcome
status: Proposed
---

# AD-0066 · Carry a review into a change plan

- Human decision owner: Project maintainer
- Delivery status: Proposed for company outcome reviews in #124
- Dependencies: AD-0042, company changes and local invoice journal

## Context

A process owner who chooses to explore a change should be able to compare
alternatives without reselecting a company or exposing case data.

## First Implementation Slice

Offer a local change plan for the latest decision on a target for one
sample. Let the owner name the plan and choose how to handle policies.
Check the company, process, blueprint, sample, goal version, decision and
current service link in the same transaction as creation. Reuse existing
plan review and comparison tools. Keep the original decision reference and
revision labels as history even after the design changes. Identify simulations
and incomplete evidence explicitly. A plan never authorizes deployment.
Keep private case data, rates and feedback out of the plan and public exports.

## Validation

Test stale and superseded decisions, duplicate requests and company isolation.
Follow a simulated review through local creation and reopen. Confirm public
receipt exports stay independent of the private plan.
