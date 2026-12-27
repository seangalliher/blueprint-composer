# Invoice lines v1.0.1 · Blueprint Composer contributors · Apache-2.0
# Synthetic USD example. Supply policy from reviewed configuration.
import json
import re


def _unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Repeated field")
    return obj


def _key(row):
    key = (row["order"], row["line"])
    if any(type(s) is not str or not re.fullmatch(r"[A-Z0-9_-]{1,40}", s) for s in key):
        raise ValueError("Invalid order or line")
    return key


def _positive(n):
    if type(n) is not int or not 1 <= n <= 1000000:
        raise ValueError("Invalid units or cents")
    return n


def _review(reason, lines=None):
    return {"reason": reason, "lines": lines or [], "requiresReview": True}


def main(inputs):
    """Group unique receipt rows within one invoice and legal entity."""
    try:
        policy = inputs.get("policy")
        if policy not in ("1%", "2%"):
            return _review("unknown_policy")
        percent = int(policy[0])
        raw = inputs.get("evidence")
        if type(raw) is not str or not 1 <= len(raw) <= 32768:
            return _review("invalid_evidence")
        data = json.loads(raw, object_pairs_hook=_unique)
        if type(data) is not dict or data.keys() != {"currency", "lines", "receipts"}:
            return _review("invalid_evidence")
        if data["currency"] != "USD":
            return _review("unsupported_currency")
        lines, rows = data["lines"], data["receipts"]
        if type(lines) is not list or not 1 <= len(lines) <= 25:
            return _review("invalid_lines")
        if type(rows) is not list or not 1 <= len(rows) <= 100:
            return _review("invalid_receipts")
        targets, totals, seen = {}, {}, set()
        for line in lines:
            if type(line) is not dict or line.keys() != {
                "order", "line", "ordered", "billed", "orderUnitCents", "invoiceUnitCents"
            }:
                return _review("invalid_evidence")
            key = _key(line)
            targets[key] = tuple(_positive(line[k]) for k in (
                "ordered", "billed", "orderUnitCents", "invoiceUnitCents"
            ))
        for row in rows:
            if type(row) is not dict or row.keys() != {"order", "line", "id", "units"}:
                return _review("invalid_evidence")
            key = _key(row)
            receipt = row["id"]
            if type(receipt) is not str or not re.fullmatch(r"[A-Z0-9_-]{1,40}", receipt):
                return _review("invalid_evidence")
            seen.add(receipt)
            totals[key] = totals.get(key, 0) + _positive(row["units"])
        # Validate all rows first. Never expose totals when any check fails.
        if len(targets) != len(lines):
            return _review("duplicate_line")
        if not totals.keys() <= targets.keys():
            return _review("unmatched_receipt")
        if len(seen) != len(rows):
            return _review("duplicate_receipt")
        if targets.keys() != totals.keys():
            return _review("missing_receipts")
        results = []
        flagged = False
        for key in sorted(targets):
            ordered, billed, price, actual = targets[key]
            delta = (actual - price) * billed
            quantity = ordered != billed or totals[key] != billed
            variance = abs(actual - price) * 100 > price * percent or abs(delta) > 10000
            flagged = flagged or quantity or variance
            results.append({"order": key[0], "line": key[1], "receivedUnits": totals[key],
                            "priceDifferenceCents": delta, "quantityMismatch": quantity,
                            "priceVariance": variance})
        return _review("investigate" if flagged else "within_example_limits", results)
    except (AttributeError, KeyError, RecursionError, TypeError, ValueError):
        return _review("invalid_evidence")
