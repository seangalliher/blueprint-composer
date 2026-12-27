"""Execute only the fixed repository example. Never accept a file path or user code."""
from decimal import Decimal
from itertools import permutations, product
import json
import runpy
import unittest
from pathlib import Path

sample = Path(__file__).resolve().parents[1] / "src/domain/split-receipts"
main = runpy.run_path(str(sample.with_suffix(".py")))["main"]
examples = json.loads(sample.with_suffix(".json").read_text(encoding="utf8"))


class CommunityReplay(unittest.TestCase):
    def test_split_delivery(self):
        path = Path(__file__).with_name("receipt-replay.json")
        cases = json.loads(path.read_text(encoding="utf8"))
        self.assertEqual([case["name"] for case in cases], [
            "Monday only", "Both deliveries", "Repeated Tuesday receipt",
            "Tuesday reversed", "Tuesday on another line", "Higher price",
        ])
        for case in cases:
            with self.subTest(case=case["name"]):
                data = case["evidence"]
                rows = data["receipts"]
                # Illustrative old rule uses the earliest delivery only.
                first = rows[0]["units"]
                self.assertLess(first, data["billed"])
                for order in [rows, rows[::-1]]:
                    raw = json.dumps(dict(data, receipts=order))
                    result = main({"evidence": raw})
                    self.assertEqual(result, case["expected"])
                    self.assertIs(result["requiresReview"], True)
                    self.assertEqual(result["reason"] == "within_example_limits",
                                     case["name"] == "Both deliveries")
                print(f'{case["name"]} | first receipt: {first}/{data["billed"]}'
                      f' | revised: {result["reason"]} | human review required')


class ReceiptTests(unittest.TestCase):
    def test_displayed_cases(self):
        for case in examples:
            raw = json.dumps(case["evidence"])
            for _ in range(2):
                self.assertEqual(main({"evidence": raw}), case["expected"])

    def test_bad_inputs(self):
        for raw in [None, "", {}, "{}", "[]", "[", "[" * 5000, " " * 32769,
                    '{"order":"PO1",' + json.dumps(examples[0]["evidence"])[1:]]:
            self.assertEqual(main({"evidence": raw})["reason"], "invalid_evidence")

    def check(self, reason, **patch):
        data = {**examples[1]["evidence"], **patch}
        result = main({"evidence": json.dumps(data)})
        self.assertEqual(result["reason"], reason)
        self.assertIs(result["requiresReview"], True)
        return result

    def test_bounds(self):
        for value in [False, 0, -1, 1000001, 1.5, "10", None]:
            self.check("invalid_evidence", billed=value)
        self.check("invalid_evidence", invoiceUnitCents=9999.5)
        self.check("unsupported_currency", currency="EUR")
        self.check("missing_or_excess_receipts", receipts=[])
        self.check("missing_or_excess_receipts", receipts=[{}] * 101)
        row = examples[0]["evidence"]["receipts"][0]
        self.check("different_line", receipts=[dict(row, line="2")])
        self.check("different_line", receipts=[dict(row, order="PO2")])
        self.check("invalid_evidence", receipts=[dict(row, units=-1)])
        self.check("quantity_mismatch", ordered=11, invoiceUnitCents=15000)

    def test_mixed_receipt_faults(self):
        row = examples[0]["evidence"]["receipts"][0]
        mixed = [row, row, dict(row, order="OTHER")]
        for rows, reason in [(mixed, "different_line"),
                             (mixed + [dict(row, units=-1)], "invalid_evidence")]:
            for order in permutations(rows):
                with self.subTest(reason=reason, rows=order):
                    result = self.check(reason, receipts=order)
                    self.assertIsNone(result["receivedUnits"])
                    self.assertIsNone(result["priceDifferenceCents"])

    def test_exact_amount_and_percent(self):
        self.check("within_example_limits", orderUnitCents=100000, invoiceUnitCents=101000)
        self.check("price_variance", orderUnitCents=100000, invoiceUnitCents=101001)
        self.check("within_example_limits", invoiceUnitCents=9800)
        result = self.check("price_variance", invoiceUnitCents=9799)
        self.assertEqual(result["priceDifferenceCents"], -2010)
        self.check("within_example_limits", orderUnitCents=101, invoiceUnitCents=103)
        self.check("price_variance", orderUnitCents=101, invoiceUnitCents=104)


multi = sample.with_name("invoice-lines")
compare = runpy.run_path(str(multi.with_suffix(".py")))["main"]
example = json.loads(multi.with_suffix(".json").read_text(encoding="utf8"))


class InvoiceTests(unittest.TestCase):
    def setUp(self):
        self.data = json.loads(json.dumps(example["evidence"]))

    def result(self, policy="2%"):
        result = compare({"policy": policy, "evidence": json.dumps(self.data)})
        self.assertIs(result["requiresReview"], True)
        return result

    def test_review_both_policies(self):
        for case in example["cases"]:
            for _ in range(2):
                self.assertEqual(self.result(case["policy"]), case["expected"])
                self.data["lines"].reverse()
                self.data["receipts"].reverse()

    def test_policy_is_separate(self):
        for unknown in [None, 1, True, "0%", "3%", {}]:
            self.assertEqual(self.result(unknown)["reason"], "unknown_policy")
        self.data["policy"] = "2%"
        self.assertEqual(self.result("1%")["reason"], "invalid_evidence")

    def test_reject_partial_results(self):
        for reason, field, patch in [
            ("duplicate_line", "lines", {"order": "PO1"}),
            ("duplicate_receipt", "receipts", {"id": "R1"}),
            ("unmatched_receipt", "receipts", {"line": "2"}),
            ("invalid_evidence", "lines", {"billed": True}),
            ("invalid_evidence", "receipts", {"units": 1.5}),
        ]:
            self.data[field][1].update(patch)
            self.assertEqual(self.result(), {"reason": reason, "lines": [], "requiresReview": True})
            self.setUp()
        self.data["receipts"].pop(1)
        self.assertEqual(self.result()["reason"], "missing_receipts")

    def test_mixed_invoice_faults(self):
        line, row = self.data["lines"][0], self.data["receipts"][0]
        mixed = [row, row, dict(row, order="OTHER")]
        for lines, rows, reason in [
            ([line], mixed, "unmatched_receipt"),
            ([line], mixed + [dict(row, units=0)], "invalid_evidence"),
            ([line, line], mixed, "duplicate_line"),
            ([line, line, dict(line, billed=False)], mixed, "invalid_evidence"),
            ([line, line], [dict(row, units=0)], "invalid_evidence"),
        ]:
            for items in permutations(lines):
                for receipts in permutations(rows):
                    with self.subTest(lines=items, receipts=receipts):
                        self.data.update(lines=items, receipts=receipts)
                        self.assertEqual(self.result(), {"reason": reason, "lines": [], "requiresReview": True})

    def test_decimal_limits_independent_of_receipt_order(self):
        prices = [1, 50, 99, 100, 101, 5000, 10000, 100000, 980000]
        for price, qty, percent in product(prices, [2, 10, 101, 1000, 1000000], [1, 2]):
            # Probe the last whole cent within each limit and the next cent outside.
            relative, absolute = price * percent // 100, 10000 // qty
            offsets = sorted({0, 1, relative, relative + 1, absolute, absolute + 1})
            for sign, offset in product([-1, 1], offsets):
                actual = price + sign * offset
                if not 1 <= actual <= 1000000:
                    continue
                unit_change = Decimal(actual - price)
                flag = abs(unit_change / price) > Decimal(percent) / 100 or abs(unit_change * qty / 100) > 100
                line = dict(order="PO", line="1", ordered=qty, billed=qty,
                            orderUnitCents=price, invoiceUnitCents=actual)
                rows = [dict(order="PO", line="1", id="A", units=1),
                        dict(order="PO", line="1", id="B", units=qty - 1)]
                reason = "investigate" if flag else "within_example_limits"
                expected = dict(order="PO", line="1", receivedUnits=qty, priceDifferenceCents=int(unit_change * qty),
                                quantityMismatch=False, priceVariance=flag)
                for receipts in [rows, rows[::-1]]:
                    with self.subTest(price=price, qty=qty, percent=percent, actual=actual):
                        self.data = dict(currency="USD", lines=[line], receipts=receipts)
                        self.assertEqual(self.result(f"{percent}%"),
                                         dict(reason=reason, lines=[expected], requiresReview=True))
                        if percent == 2:
                            raw = json.dumps(dict(line, currency="USD", receipts=receipts))
                            self.assertEqual(main({"evidence": raw}), dict(
                                reason="price_variance" if flag else "within_example_limits",
                                receivedUnits=qty, priceDifferenceCents=int(unit_change * qty), requiresReview=True))

    def test_per_line_limits(self):
        line = self.data["lines"][0]
        for cost, flag in [(101000, False), (101001, True), (99000, False), (98999, True)]:
            line.update(orderUnitCents=100000, invoiceUnitCents=cost)
            self.assertIs(self.result("1%")["lines"][0]["priceVariance"], flag)
        line.update(orderUnitCents=10000, invoiceUnitCents=10200)
        self.assertFalse(self.result()["lines"][0]["priceVariance"])
        line.update(invoiceUnitCents=10201)
        self.data["receipts"][0]["units"] = 5
        result = self.result()
        self.assertTrue(result["lines"][0]["priceVariance"])
        self.assertTrue(result["lines"][0]["quantityMismatch"])
        self.assertFalse(result["lines"][1]["quantityMismatch"])
        self.assertEqual(result["reason"], "investigate")


if __name__ == "__main__":
    unittest.main()
