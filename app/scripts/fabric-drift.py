"""Offline review of an approved subset of a private Fabric Turtle export."""
import contextlib
from datetime import date, timedelta
from hashlib import sha256
import io
import json
import logging
from pathlib import Path
import re
import sys
import unicodedata
from uuid import UUID

from rdflib import Graph, Literal, OWL, RDF, RDFS, URIRef, XSD

REFERENCE = Path(__file__).resolve().parents[2] / "samples/fabric-schema/mapping.json"
KINDS = {"types": OWL.Class, "properties": OWL.DatatypeProperty, "relationships": OWL.ObjectProperty}


def require(condition):
    if not condition:
        raise ValueError("Unknown or unreviewed input")


def load(path):
    require(not path.is_symlink() and path.is_file())
    with path.open("rb") as stream:
        data = stream.read(2_000_001)
    require(len(data) <= 2_000_000)
    return data


def unique(items):
    result = dict(items)
    require(len(items) == len(result))
    return result


def decode(data):
    return json.loads(data.decode("utf-8"), object_pairs_hook=unique)


def scope(value):
    require(set(value) == {"tenant", "workspace", "ontology", "company", "revision"})
    for field in ("tenant", "workspace", "ontology", "company"):
        require(str(UUID(value[field])) == value[field] and UUID(value[field]).int)
    require(type(value["revision"]) is int and value["revision"] > 0)
    return value


def normalize(value):
    require(isinstance(value, str) and 0 < len(value) <= 256)
    text = " ".join(unicodedata.normalize("NFC", value).split())
    require(text)
    return text


def describe(graph, iri, kind, metadata, reverse):
    # Unsupported RDF constructs must not masquerade as a confirmed change.
    allowed = {RDF.type, RDFS.label, RDFS.comment}
    if kind != OWL.Class:
        allowed.update((RDFS.domain, RDFS.range))
    if not set(graph.predicates(iri)) <= allowed or set(graph.objects(iri, RDF.type)) != {kind}:
        return None
    labels = list(graph.objects(iri, RDFS.label))
    if len(labels) != 1 or not isinstance(labels[0], Literal) or labels[0].language or labels[0].datatype not in (None, XSD.string):
        return None
    row = {"label": normalize(labels[0])}
    if not isinstance(metadata, dict):
        return None
    if kind == OWL.Class:
        if set(metadata) != {"keys"} or not isinstance(metadata["keys"], list):
            return None
        keys = metadata["keys"]
        if any(not isinstance(k, str) or not k.strip() for k in keys) or len(keys) != len(set(keys)):
            return None
        row["keys"] = sorted(keys)
    else:
        domains = list(graph.objects(iri, RDFS.domain))
        ranges = list(graph.objects(iri, RDFS.range))
        if len(domains) != 1 or len(ranges) != 1 or domains[0] not in reverse:
            return None
        row["domain"] = reverse[domains[0]]
        if kind == OWL.ObjectProperty:
            if ranges[0] not in reverse or metadata != {}:
                return None
            row["range"] = reverse[ranges[0]]
        else:
            if set(metadata) != {"unit"} or ranges[0] not in {XSD.string, XSD.integer, XSD.decimal, XSD.boolean, XSD.date}:
                return None
            row["range"] = str(ranges[0])
            row["unit"] = normalize(metadata["unit"]) if metadata["unit"] is not None else None
    return row


def compare(folder, today, approval=None):
    mapping = load(REFERENCE)
    require(sha256(mapping).hexdigest() == "7bb67ab1cb53294f411b7b09c1c081f1563e13f1755ff4434ecee0f94c4878f8")
    reference = decode(mapping)
    catalog = {row["id"]: (kind, row) for group, kind in KINDS.items() for row in reference[group]}
    plan = decode(load(folder / "review.json"))
    require(set(plan) == {"scope", "approved", "baselineHash", "bindings", "maxAgeDays"})
    require(plan["approved"] is True and type(plan["maxAgeDays"]) is int and 1 <= plan["maxAgeDays"] <= 365)
    target = scope(plan["scope"])
    bindings = plan["bindings"]
    require(isinstance(bindings, dict) and bindings and set(bindings) <= catalog.keys())
    require(all(isinstance(v, str) and re.fullmatch(r"(?:https://|urn:)[^\\\s<>]+", v) for v in bindings.values()))
    reverse = unique([(URIRef(value), name) for name, value in bindings.items()])
    classes = {iri: name for iri, name in reverse.items() if catalog[name][0] == OWL.Class}
    fingerprint = sha256()
    fingerprint.update(json.dumps(plan, sort_keys=True).encode())
    snapshots = []
    for prefix in ("baseline", "current"):
        data = load(folder / (prefix + ".json"))
        if prefix == "baseline":
            require(sha256(data).hexdigest() == plan["baselineHash"])
        meta = decode(data)
        require(set(meta) == {"scope", "access", "complete", "reviewAllowed", "captured", "fileHash", "details"})
        require(scope(meta["scope"]) == target)
        require(meta["reviewAllowed"] is True and meta["access"] == "readable" and meta["complete"] is True)
        require(isinstance(meta["details"], dict) and set(meta["details"]) <= bindings.keys())
        when = date.fromisoformat(meta["captured"])
        require(when <= today)
        if snapshots:
            require(snapshots[0][0] < when and today - when <= timedelta(days=plan["maxAgeDays"]))
        fingerprint.update(data)
        snapshots.append((when, meta))
    # Check both attestations before opening either private schema.
    versions = []
    for prefix, (_, meta) in zip(("baseline", "current"), snapshots):
        raw = load(folder / (prefix + ".ttl"))
        require(sha256(raw).hexdigest() == meta["fileHash"])
        graph = Graph().parse(data=raw.decode("utf-8"), format="turtle")
        rows = {}
        for iri, name in reverse.items():
            kind, spec = catalog[name]
            if not any(graph.triples((iri, None, None))):
                rows[name] = "absent"
                continue
            row = describe(graph, iri, kind, meta["details"].get(name, {}), classes)
            rows[name] = row
            if prefix == "baseline":
                require(row is not None)
                if kind != OWL.Class:
                    require(row["domain"] == spec["domain"])
                    if kind == OWL.ObjectProperty:
                        require(row["range"] == spec["range"])
        for name, row in rows.items():
            if isinstance(row, dict) and any(not isinstance(rows[row[k]], dict) for k in ("domain", "range")
                                             if k in row and row[k] in rows):
                rows[name] = None
        if prefix == "baseline":
            require(all(isinstance(row, dict) for row in rows.values()))
        versions.append(rows)

    before, after = versions
    differences = {}
    for name in sorted(bindings):
        old, new = before[name], after[name]
        if new == "absent":
            differences[name] = ["absent in export"]
        elif new is None:
            differences[name] = ["unknown"]
        elif new != old:
            fields = [key for key in old if old[key] != new[key]]
            if catalog[name][0] == OWL.ObjectProperty and new["domain"] == old["range"] and new["range"] == old["domain"] and old["domain"] != old["range"]:
                fields = ["direction"] + [f for f in fields if f not in ("domain", "range")]
            differences[name] = fields
    # Include the precise diff as well as the scope and both file hashes.
    fingerprint.update(json.dumps(differences, sort_keys=True).encode())
    digest = fingerprint.hexdigest()
    result = {"checked": len(bindings), "review": digest, "differences": differences}
    if approval is not None:
        require(approval == digest)
        result["proposal"] = [
            {"concept": name, "review": fields,
             "action": "Obtain complete evidence" if fields == ["unknown"] else
                       "Verify presence with the owner" if fields == ["absent in export"] else
                       "Review mapping with the process owner"}
            for name, fields in differences.items()
        ]
    return result


if __name__ == "__main__":
    try:
        require(len(sys.argv) == 2 or (len(sys.argv) == 4 and sys.argv[2] == "--propose"))
        logging.disable(logging.CRITICAL)
        # RDF library warnings and exception messages can contain private terms.
        with contextlib.redirect_stderr(io.StringIO()), contextlib.redirect_stdout(io.StringIO()):
            report = compare(Path(sys.argv[1]), date.today(), sys.argv[3] if len(sys.argv) == 4 else None)
        print(json.dumps(report, indent=2))
    except Exception:
        raise SystemExit("Unknown. Check scope, approval, access, dates, file hashes and schema. No proposal.") from None
