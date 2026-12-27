# Split receipts v1.0.1 · Blueprint Composer contributors · Apache-2.0
# Synthetic example for Studio Code (preview). No approval or ERP operations.
import json
import re


def _unique(pairs):
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Repeated field")
    return obj


def _id(value):
    if type(value) is not str or not re.fullmatch(r"[A-Z0-9_-]{1,40}", value):
        raise ValueError("Expected normalized identifier")
    return value


def _positive(value):
    if type(value) is not int or not 1 <= value <= 1000000:
        raise ValueError("Expected bounded positive whole number")
    return value


def _review(reason, received=None, delta=None):
    return {"reason": reason, "receivedUnits": received,
            "priceDifferenceCents": delta, "requiresReview": True}


def main(inputs):
    """One normalized USD purchase line, with unique posted receipt row IDs."""
    try:
        raw = inputs.get("evidence")
        if type(raw) is not str or not 1 <= len(raw) <= 32768:
            return _review("invalid_evidence")
        data = json.loads(raw, object_pairs_hook=_unique)
        fields = {"order", "line", "currency", "ordered", "billed",
                  "orderUnitCents", "invoiceUnitCents", "receipts"}
        if type(data) is not dict or data.keys() != fields:
            return _review("invalid_evidence")
        if data["currency"] != "USD":
            return _review("unsupported_currency")
        target = (_id(data["order"]), _id(data["line"]))
        ordered = _positive(data["ordered"])
        billed = _positive(data["billed"])
        price = _positive(data["orderUnitCents"])
        change = _positive(data["invoiceUnitCents"]) - price
        rows = data["receipts"]
        if type(rows) is not list or not 1 <= len(rows) <= 100:
            return _review("missing_or_excess_receipts")
        seen = set()
        different_line = False
        received = 0
        for row in rows:
            if type(row) is not dict or row.keys() != {"order", "line", "id", "units"}:
                return _review("invalid_evidence")
            if (_id(row["order"]), _id(row["line"])) != target:
                different_line = True
            seen.add(_id(row["id"]))
            received += _positive(row["units"])
        # Report one consistent reason, independent of connector row order.
        if different_line:
            return _review("different_line")
        if len(seen) != len(rows):
            return _review("duplicate_receipt")
        delta = change * billed
        if ordered != billed or received != billed:
            return _review("quantity_mismatch", received, delta)
        if abs(change) * 100 > price * 2 or abs(delta) > 10000:
            return _review("price_variance", received, delta)
        return _review("within_example_limits", received, delta)
    except (AttributeError, KeyError, RecursionError, TypeError, ValueError):
        return _review("invalid_evidence")
