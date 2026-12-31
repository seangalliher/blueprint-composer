"""Compare a local Turtle file with the reviewed schema. No network or writes."""
import json
import sys
from pathlib import Path

from rdflib import Graph, Literal, Namespace, OWL, RDF, RDFS, URIRef, XSD

here = Path(__file__).parent
mapping = json.loads((here / "mapping.json").read_text(encoding="utf-8"))
ns = Namespace(mapping["namespace"])
source = here / "schema.ttl" if len(sys.argv) == 1 else Path(sys.argv[1])
if len(sys.argv) > 2 or source.stat().st_size > 2_000_000:
    raise SystemExit("Expected one local Turtle file under 2 MB.")
try:
    graph = Graph().parse(data=source.read_text(encoding="utf-8"), format="turtle")
except Exception:
    raise SystemExit("Cannot parse this Turtle file. Review it locally.") from None

# Use only reviewed names in diagnostics. A service export can contain private labels.
expected = {}
for group, kind in (("types", OWL.Class), ("properties", OWL.DatatypeProperty),
                    ("relationships", OWL.ObjectProperty)):
    for row in mapping[group]:
        name = row["id"]
        if name in expected:
            raise SystemExit("Duplicate expected name.")
        expected[name] = (kind, row)
if len(expected) != 62:
    raise SystemExit("Unexpected reference size.")

resolved = {}
for name in expected:
    candidates = set(graph.subjects(RDFS.label, Literal(name)))
    if any(graph.triples((ns[name], None, None))):
        candidates.add(ns[name])
    if len(candidates) == 1 and isinstance(next(iter(candidates)), URIRef):
        resolved[name] = next(iter(candidates))

matched = 0
for name, (kind, row) in expected.items():
    iri = resolved.get(name)
    if iri is None or list(resolved.values()).count(iri) != 1:
        print(name, "missing or ambiguous")
        continue
    wanted = {(RDF.type, kind), (RDFS.label, Literal(name))}
    if kind != OWL.Class:
        target = XSD.string if kind == OWL.DatatypeProperty else resolved.get(row["range"])
        wanted.add((RDFS.domain, resolved.get(row["domain"])))
        wanted.add((RDFS.range, target))
    if set(graph.predicate_objects(iri)) != wanted:
        print(name, "type, label, endpoints or metadata changed")
    elif iri != ns[name]:
        print(name, "identifier changed")
    else:
        matched += 1
extra = len(set(graph.subjects()) - set(resolved.values()))
print(f"{matched}/{len(expected)} exact concepts, {extra} extra subjects, {len(graph)} triples")
if matched != len(expected) or extra:
    raise SystemExit(1)
