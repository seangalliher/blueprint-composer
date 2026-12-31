"""Synthetic local exercises. No service, policy, tenant or credential required."""
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from uuid import uuid4

SCRIPT = Path(__file__).with_name("fabric-drift.py")
SCHEMA = SCRIPT.resolve().parents[2] / "samples/fabric-schema/schema.ttl"
TODAY = date.today()


def digest(data):
    return sha256(data).hexdigest()


class Drift(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.scope = {key: str(uuid4()) for key in ("tenant", "workspace", "ontology", "company")}
        self.scope["revision"] = 2
        self.namespace = "urn:private:customer-secret:"
        self.ttl = SCHEMA.read_text(encoding="utf-8").replace(
            "https://github.com/seangalliher/blueprint-composer/ontology/v1#", self.namespace)
        self.ttl = self.ttl.replace('"BusinessRole"', '"Private regional reviewer"')
        self.details = {"BusinessRole": {"keys": ["private-key", "region"]},
                        "ProcessStep": {"keys": []}, "ProcessStepName": {"unit": "minutes"}}
        self.base = {"scope": self.scope, "access": "readable", "complete": True, "reviewAllowed": True,
                     "details": self.details, "captured": str(TODAY - timedelta(days=30))}
        self.current = dict(self.base, captured=str(TODAY))
        self.plan = {"scope": self.scope, "maxAgeDays": 7, "approved": True,
                     "bindings": {name: self.namespace + name for name in (*self.details, "BusinessRoleApprovesProcessStep")}}
        self.save()

    def save(self, ttl=None):
        for prefix, fields, text in [("baseline", self.base, self.ttl), ("current", self.current, self.ttl if ttl is None else ttl)]:
            raw = text.encode()
            (self.folder / (prefix + ".ttl")).write_bytes(raw)
            metadata = json.dumps(dict(fields, fileHash=digest(raw))).encode()
            (self.folder / (prefix + ".json")).write_bytes(metadata)
            if prefix == "baseline":
                self.plan["baselineHash"] = digest(metadata)
        (self.folder / "review.json").write_text(json.dumps(self.plan), encoding="utf-8")

    def check(self, token=None, refused=False):
        command = [sys.executable, "-I", "-B", str(SCRIPT), str(self.folder)]
        if token is not None:
            command.extend(["--propose", token])
        result = subprocess.run(command, capture_output=True, text=True, timeout=20)
        for private in [*self.scope.values(), self.namespace, "Private regional reviewer", "private-key", "new-secret", str(self.folder)]:
            if isinstance(private, str):
                self.assertNotIn(private, result.stdout + result.stderr)
        if refused:
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("No proposal", result.stderr)
            self.assertEqual(result.stdout, "")
            return
        self.assertEqual(result.returncode, 0, result.stderr)
        return json.loads(result.stdout)

    def test_normalizes_and_requires_review_again_after_edit(self):
        self.current["details"] = dict(self.details, BusinessRole={"keys": ["region", "private-key"]})
        self.save(self.ttl.replace("Private regional", "Private   regional"))
        first = self.check()
        self.assertEqual(first["differences"], {})
        self.assertNotIn("proposal", first)
        self.current["details"] = dict(self.details, BusinessRole={"keys": ["region"]}, ProcessStepName={"unit": "hours"})
        self.save(self.ttl.replace("domain c:BusinessRole ; rdfs:range c:ProcessStep",
                                   "domain c:ProcessStep ; rdfs:range c:BusinessRole"))
        self.check(first["review"], refused=True)
        preview = self.check()
        self.assertEqual(preview["differences"], {"BusinessRole": ["keys"], "ProcessStepName": ["unit"],
                                                  "BusinessRoleApprovesProcessStep": ["direction"]})
        before = {f.name: f.read_bytes() for f in self.folder.iterdir()}
        self.assertEqual(len(self.check(preview["review"])["proposal"]), 3)
        self.assertEqual(before, {f.name: f.read_bytes() for f in self.folder.iterdir()})

    def test_unknown_metadata_and_absence_are_not_deletions(self):
        self.save(self.ttl.replace("Private regional reviewer", "new-secret").replace("xsd:string", "xsd:anyURI"))
        self.assertEqual(self.check()["differences"], {"BusinessRole": ["label"], "ProcessStepName": ["unknown"]})
        self.current["details"] = {}
        self.save()
        self.assertTrue(all(v == ["unknown"] for v in self.check()["differences"].values()))
        self.current["details"] = self.details
        self.save("\n".join(line for line in self.ttl.splitlines() if not line.startswith("c:ProcessStepName ")))
        result = self.check()
        self.assertEqual(result["differences"], {"ProcessStepName": ["absent in export"]})
        self.assertEqual(self.check(result["review"])["proposal"][0]["action"], "Verify presence with the owner")

    def test_rejects_incompatible_scope_and_stale_or_inaccessible_metadata(self):
        original = self.current
        changes = [{"scope": dict(self.scope, **{k: 3 if k == "revision" else str(uuid4())})} for k in self.scope]
        changes += [{"complete": False}, {"access": "revoked"}, {"reviewAllowed": False},
                    {"captured": str(TODAY - timedelta(days=8))}, {"captured": str(TODAY + timedelta(days=1))}]
        for patch in changes:
            self.current = dict(original, **patch)
            self.save()
            self.check(refused=True)

    def test_rejects_unapproved_corrupt_or_ambiguous_data(self):
        self.plan["approved"] = False
        self.save()
        self.check(refused=True)
        self.plan["approved"] = True
        self.save("new-secret invalid ttl")
        self.check(refused=True)
        self.save()
        (self.folder / "current.ttl").write_text("new-secret", encoding="utf-8")
        self.check(refused=True)
        self.save()
        (self.folder / "baseline.json").write_text("{}", encoding="utf-8")
        self.check(refused=True)
        self.plan["bindings"]["ProcessStep"] = self.plan["bindings"]["BusinessRole"]
        self.save()
        self.check(refused=True)


if __name__ == "__main__":
    unittest.main()
