"""The disposable pinned CLI must refuse execution if OS containment is absent."""
import contextlib
import io
import json
from pathlib import Path
import sys
import unittest
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'native'))
import occt8_bridge


class CliContainment(unittest.TestCase):
    def test_job_setup_failure_never_invokes_native_execution(self):
        request = json.loads((ROOT / 'native/examples/plate-two-holes.request.json').read_text())
        output = io.StringIO()
        with mock.patch.object(sys, 'argv', ['bridge', '--worker', 'must-not-start.exe']), \
                mock.patch.object(sys, 'stdin', io.StringIO(json.dumps(request))), \
                mock.patch.object(occt8_bridge, 'contain_one_shot_supervisor', side_effect=OSError('job nesting unavailable')), \
                mock.patch.object(occt8_bridge, 'execute') as execute, \
                contextlib.redirect_stdout(output):
            code = occt8_bridge.main()
        execute.assert_not_called()
        result = json.loads(output.getvalue())
        self.assertEqual(code, 2)
        self.assertEqual(result['status'], 'worker_crash')
        self.assertEqual(result['protocol'], request['protocol'])
        self.assertEqual(result['requestId'], request['requestId'])
        self.assertIn('containment unavailable', result['message'])


if __name__ == '__main__':
    unittest.main()
