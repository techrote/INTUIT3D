"""Windows gate source tests; optional Linux native execution is not MSVC evidence."""
from __future__ import annotations
import copy
import importlib.util
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
SPEC = importlib.util.spec_from_file_location("windows_qualification", Path(__file__).with_name("qualify_windows.py"))
q = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(q)


class WindowsQualificationSource(unittest.TestCase):
    def test_eight_real_source_fixture_requests_preserve_blind_depth_and_explicit_through(self):
        contract = q.analytic_contract(ROOT)
        before = q.source_identities(ROOT)
        cases = q.analytic_cases(ROOT)
        self.assertEqual(len(cases), 8)
        for index in range(0, len(cases), 2):
            initial, edited = cases[index][1], cases[index+1][1]
            contract.validate_analytic_request(initial)
            contract.validate_analytic_request(edited)
            self.assertEqual(edited["revision"], initial["revision"]+1)
            self.assertEqual(edited["profile"]["thickness"], initial["profile"]["thickness"]+5)
            self.assertEqual(initial["featureId"], edited["featureId"])
            for a, b in zip(initial["cuts"], edited["cuts"]):
                self.assertEqual(b["cutDepthMm"], a["cutDepthMm"]+5
                                 if a["cutDepthMm"] == initial["profile"]["thickness"] else a["cutDepthMm"])
        self.assertEqual(q.source_identities(ROOT), before)

    def test_source_inventory_contains_compiler_inputs_bridge_constraints_and_fixtures(self):
        identities = q.source_identities(ROOT)
        self.assertIn("native/occt8/analytic_profile_v7.hxx", identities)
        self.assertIn("native/occt8_analytic_contract.py", identities)
        self.assertIn("native/process_supervision.py", identities)
        self.assertEqual(len([name for name in identities if name.endswith(".request.json")]), 5)
        self.assertTrue(all(len(digest) == 64 for digest in identities.values()))

    def test_raw_floor_cases_are_contract_refusals_and_remain_serializable_for_native_bypass(self):
        contract = q.analytic_contract(ROOT)
        for name, request in q.blind_floor_negative_cases(ROOT):
            with self.assertRaisesRegex(ValueError, "blind cut leaves less"):
                contract.validate_analytic_request(request)
            canonical = contract.canonical_analytic_request(request)
            self.assertIn("INTUIT3D_OCCT8_ANALYTIC_PROFILE_V7", canonical)
            self.assertIn("windows.raw.invalid-floor.", canonical)
            self.assertGreater(request["profile"]["thickness"] - request["cuts"][0]["cutDepthMm"], 0)

    def test_analytic_receipt_guards_reject_wrong_bytes_target_and_geometry(self):
        # Synthetic receipt only tests admission guards; it is never a native pass.
        contract = q.analytic_contract(ROOT)
        request = q.analytic_cases(ROOT)[-1][1]
        metric = contract.expected_analytic_metrics(request)
        metric["valid"] = True
        for wall in metric["cylindricalWalls"]:
            wall["axisZ"] = 1
        with tempfile.TemporaryDirectory() as directory:
            step = Path(directory) / "synthetic-guard-fixture.step"
            step.write_bytes(b"ISO-10303-21;\n" + b"synthetic guard fixture, not native geometry\n"*12)
            result = {key: request[key] for key in ("protocol", "requestId", "featureId", "revision", "units")}
            result.update(backend="OCCT-cxx-8.0.1", occtVersion="8.0.1", status="validated_exact",
                          source=copy.deepcopy(metric), stepReadback=copy.deepcopy(metric), stepWritten=True,
                          stepPath=str(step), stepSha256=q.sha256(step), stepVerification="occt-8.0.1-same-engine")
            self.assertEqual(q.compare_analytic_geometry(result, request, step, contract)["stepSha256"], q.sha256(step))
            for change in (lambda r: r.update(stepSha256="0"*64), lambda r: r.update(featureId="wrong.body"),
                           lambda r: r["source"].update(solidCount=2), lambda r: r["stepReadback"].update(volumeMm3=1),
                           lambda r: r.update(stepPath=str(step.with_name("substituted.step")))):
                wrong = copy.deepcopy(result)
                change(wrong)
                with self.assertRaises(ValueError):
                    q.compare_analytic_geometry(wrong, request, step, contract)

    @unittest.skipIf(sys.platform == "win32", "non-Windows guard only")
    def test_non_windows_host_does_not_claim_msvc_or_unicode_execution(self):
        with tempfile.TemporaryDirectory() as directory:
            args = SimpleNamespace(output=Path(directory)/"evidence", kernel_tree=ROOT)
            self.assertEqual(q.qualify(args), 2)
            report = json.loads((args.output/"qualification.json").read_text())
            self.assertEqual(report["status"], "BLOCKED")
            self.assertFalse(report["nativeCppExecuted"])
            self.assertEqual(report["unicodePath"], {"status": "NOT_RUN", "qualified": False})


@unittest.skipUnless(os.environ.get("INTUIT3D_OCCT8_WORKER"), "actual pinned worker not supplied")
class WindowsGateActualNativeSourceChecks(unittest.TestCase):
    def test_actual_fixture_execution_and_native_floor_refusal(self):
        # This can run on Linux to qualify the shared gate logic. The Windows
        # workflow must still execute it with the real relocated PE executable.
        sys.path.insert(0, str(ROOT/"native"))
        from occt8_bridge import execute
        contract = q.analytic_contract(ROOT)
        worker = Path(os.environ["INTUIT3D_OCCT8_WORKER"])
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            for name, request in q.analytic_cases(ROOT):
                step = folder/(name+".step")
                result = execute(request, worker=worker, step_output=step)
                checked = q.compare_analytic_geometry(result, request, step, contract)
                self.assertEqual(checked["observed"]["source"]["solidCount"], 1)
                self.assertEqual(checked["stepSha256"], q.sha256(step))
            for name, request in q.blind_floor_negative_cases(ROOT):
                canonical, receipt, step = (folder/(name+suffix) for suffix in (".txt", ".json", ".step"))
                canonical.write_text(contract.canonical_analytic_request(request))
                result = subprocess.run([str(worker), str(canonical), str(receipt), str(step)],
                                        capture_output=True, timeout=15)
                self.assertEqual(result.returncode, 2)
                self.assertIn(b"blind cut leaves less than 0.000001 mm", result.stderr)
                self.assertFalse(receipt.exists())
                self.assertFalse(step.exists())


if __name__ == "__main__":
    unittest.main()
