# Did the supplier really ship too few units?

Accounts payable receives an invoice for ten units at $100 each. Eight
arrived on Monday. Two arrived on Tuesday. A rule that reads only the
first delivery still flags two missing units. The reviewer could spend
time chasing a shipment that already arrived.

## Try the change

From the repository root with Python 3, run

```sh
python -I -B app/scripts/test-receipts.py CommunityReplay
```

This runs the [same Python example](../../app/src/domain/split-receipts.py)
shown in Composer against [six invented cases](../../app/scripts/receipt-replay.json).
The first-receipt comparison illustrates a design mistake. It makes no
assumptions about the standard behavior of Dynamics 365.

| Evidence | First receipt alone | Revised recommendation for the reviewer |
| --- | --- | --- |
| Monday only | 8 of 10 | Investigate two missing units. |
| Monday and Tuesday | 8 of 10 | All ten accounted for. Continue normal human review. |
| Tuesday appears twice | 8 of 10 | Investigate the duplicate receipt ID. |
| Tuesday reversed | 8 of 10 | Stop and reconcile the reversal manually. |
| Tuesday belongs to another line | 8 of 10 | Check the purchase order line before combining deliveries. |
| Invoice price rises to $103 | 8 of 10 | Quantity matches. Review the $30 difference against the sample 2% limit. |

The test repeats each proposed calculation with the receipts in reverse
order. Every result requires human review. The sample cannot approve, post
or pay an invoice. It assumes one USD order line, whole units in the same
unit of measure and unique posted receipt IDs. Negative quantities stop
the calculation. A real implementation needs an authoritative source for
receipt status, reversals and previously invoiced quantities.

## When more than one check fails

In version 1.0.1 both examples check all row values before choosing a
reason. An invalid quantity takes precedence over duplicate IDs even if
the connector returns the duplicate first. For valid rows, check duplicate
order lines first in the multi-line example, then unmatched receipts,
duplicate receipt IDs and missing receipt groups. The single-line example
checks for the wrong order or line before duplicate IDs. Neither shows
partial totals for these errors. Correct the evidence and review the full
case again. No automatic retry is involved.

Run `python -I -B app/scripts/test-receipts.py` for the complete local suite,
including permutations of deliveries and invoice lines with multiple faults.
A separate decimal calculation checks both price increases and decreases
at the 1%, 2% and $100 boundaries. Unit prices stay in whole cents.

## Decide whether to adopt it

**Local simulation.** One false shortage disappears. The other five cases
still call for investigation. These examples establish no savings estimate.

**Sandbox verification pending for this set.** In a separate manual test
workflow, compare each synthetic input with its expected result and check
the actual approval route. A review flag alone cannot enforce approval.

**Independent reproduction pending.** A second team can rerun the command
at the same Git revision and add a local edge case. Share only invented
evidence, the revision and the observed behavior. Keep company policies,
records and run links private.

To measure value after a controlled rollout, compare false shortage flags
per 100 fully delivered split invoices and median review time before and
after. Also check for missed shortages and skipped approvals. A faster
review that loses either control is a reason to revisit the design.

[Return to the company model](../company-factory.md)
