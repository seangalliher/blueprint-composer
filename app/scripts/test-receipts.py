"""Execute only the fixed repository example. Never accept a file path or user code."""
import json
import runpy
import unittest
from pathlib import Path

sample = Path(__file__).resolve().parents[1] / "src/domain/split-receipts"
main = runpy.run_path(str(sample.with_suffix(".py")))["main"]
examples = json.loads(sample.with_suffix(".json").read_text(encoding="utf8"))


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

    def test_exact_amount_and_percent(self):
        self.check("within_example_limits", orderUnitCents=100000, invoiceUnitCents=101000)
        self.check("price_variance", orderUnitCents=100000, invoiceUnitCents=101001)
        self.check("within_example_limits", invoiceUnitCents=9800)
        result = self.check("price_variance", invoiceUnitCents=9799)
        self.assertEqual(result["priceDifferenceCents"], -2010)
        self.check("within_example_limits", orderUnitCents=101, invoiceUnitCents=103)
        self.check("price_variance", orderUnitCents=101, invoiceUnitCents=104)


if __name__ == "__main__":
    unittest.main()
