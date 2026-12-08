"""Adversarial process-tree tests; all run without CAD dependencies."""
from __future__ import annotations

import os
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import time
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from process_supervision import MAX_DIAGNOSTIC_BYTES, run_isolated_worker


class ProcessSupervisionTests(unittest.TestCase):
    @unittest.skipUnless(os.name == 'nt', 'actual Windows Job Object process-tree test')
    def test_one_shot_windows_job_reaps_descendants_on_normal_and_forced_exit(self):
        from native_process_observer import process_identity, same_process, terminate_owned
        native = Path(__file__).resolve().parents[1]
        observer_dir = Path(__file__).resolve().parent
        for mode in ('normal', 'forced'):
            with self.subTest(mode=mode), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp);ready = root / 'children.json';trigger = root / 'trigger';escaped = root / 'escaped'
                descendant = ("import pathlib,time\n"
                              f"trigger=pathlib.Path({str(trigger)!r})\n"
                              "deadline=time.monotonic()+10\n"
                              "while not trigger.exists() and time.monotonic()<deadline:time.sleep(.01)\n"
                              f"if trigger.exists():pathlib.Path({str(escaped)!r}).write_text('escaped')\n")
                leader = ("import pathlib,subprocess,sys,time,json,os\n"
                          f"sys.path.insert(0,{str(observer_dir)!r})\n"
                          "from native_process_observer import process_identity\n"
                          f"child=subprocess.Popen([sys.executable,'-c',{descendant!r}],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)\n"
                          f"pending=pathlib.Path({str(ready)+'.pending'!r})\n"
                          "pending.write_text(json.dumps([process_identity(os.getpid()),process_identity(child.pid)]))\n"
                          f"pending.replace({str(ready)!r})\n"
                          "time.sleep(15)\n")
                supervisor = ("import sys,subprocess,time,pathlib\n"
                              f"sys.path.insert(0,{str(native)!r})\n"
                              "from process_supervision import contain_one_shot_supervisor\n"
                              "contain_one_shot_supervisor()\n"
                              f"subprocess.Popen([sys.executable,'-c',{leader!r}],stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)\n"
                              f"while not pathlib.Path({str(ready)!r}).exists():time.sleep(.01)\n"
                              "print('protocol-flushed',flush=True)\n" +
                              ("time.sleep(15)\n" if mode == 'forced' else ""))
                parent = subprocess.Popen([sys.executable, '-c', supervisor], stdin=subprocess.DEVNULL,
                                          stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                children = []
                try:
                    deadline = time.monotonic() + 5
                    while not ready.exists() and time.monotonic() < deadline and parent.poll() is None:
                        time.sleep(.01)
                    self.assertTrue(ready.exists(), 'one-shot supervisor never created its real process descendants')
                    children = json.loads(ready.read_text())
                    self.assertTrue(all(child['running'] for child in children))
                    if mode == 'forced':
                        parent.kill()
                    stdout, stderr = parent.communicate(timeout=5)
                    if mode == 'normal':
                        self.assertEqual(parent.returncode, 0, stderr.decode(errors='replace'))
                        self.assertIn(b'protocol-flushed', stdout)
                    trigger.write_text('go')
                    time.sleep(.2)
                    for child in children:
                        self.assertFalse(same_process(process_identity(child['pid']), child['creationToken'], Path(sys.executable)),
                                         'a real descendant outlived its disposable Windows supervisor')
                    self.assertFalse(escaped.exists(), 'terminated job allowed a descendant to publish afterward')
                finally:
                    if parent.poll() is None:
                        parent.kill();parent.wait(timeout=3)
                    for child in children:
                        observed = process_identity(child['pid'])
                        if same_process(observed, child['creationToken'], Path(sys.executable)):
                            terminate_owned(child['pid'], child['creationToken'], Path(sys.executable))

    def test_result_is_code_and_diagnostic_tail_is_bounded(self):
        with tempfile.TemporaryDirectory() as tmp:
            code = 'import sys; sys.stderr.buffer.write(b"a" * 150000 + b"END"); sys.exit(7)'
            result = run_isolated_worker([sys.executable, '-c', code], cwd=Path(tmp), timeout=6)
            self.assertEqual(result.returncode, 7)
            self.assertTrue(result.stderr.endswith(b'END'))
            self.assertLessEqual(len(result.stderr), MAX_DIAGNOSTIC_BYTES)
            self.assertEqual(result.stdout, b'')

    def test_timeout_raises_without_returning_a_success_result(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(subprocess.TimeoutExpired):
                run_isolated_worker([sys.executable, '-c', 'import time; time.sleep(4)'],
                                    cwd=Path(tmp), timeout=0.1)

    @unittest.skipUnless(os.name == 'posix', 'POSIX process group test')
    def test_timeout_kills_spawned_descendant_that_outlives_leader(self):
        with tempfile.TemporaryDirectory() as tmp:
            marker, ready, trigger = (Path(tmp, n) for n in ('escaped.txt', 'spawned.txt', 'trigger'))
            payload = ("import pathlib,time\n"
                       f"trigger=pathlib.Path({str(trigger)!r})\n"
                       "while not trigger.exists(): time.sleep(.02)\n"
                       f"pathlib.Path({str(marker)!r}).write_text('escaped')\n")
            program = ("import subprocess,sys,time,pathlib\n"
                       "p=subprocess.Popen([sys.executable, '-c', " + repr(payload) + "], "
                       "stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
                       "pathlib.Path(" + repr(str(ready)) + ").write_text(str(p.pid))\n"
                       "time.sleep(8)\n")
            with self.assertRaises(subprocess.TimeoutExpired):
                run_isolated_worker([sys.executable, '-c', program], cwd=Path(tmp), timeout=3)
            self.assertTrue(ready.exists(), 'worker never actually spawned the descendant')
            trigger.write_text('go')
            time.sleep(1.6)
            self.assertFalse(marker.exists(), 'orphan geometry descendant escaped cancellation')

    @unittest.skipUnless(os.name == 'posix', 'POSIX process group test')
    def test_successful_leader_cannot_leave_spawned_background_writer(self):
        with tempfile.TemporaryDirectory() as tmp:
            marker, ready, trigger = (Path(tmp, n) for n in ('background.txt', 'spawned.txt', 'trigger'))
            payload = ("import pathlib,time\n"
                       f"trigger=pathlib.Path({str(trigger)!r})\n"
                       "while not trigger.exists(): time.sleep(.02)\n"
                       f"pathlib.Path({str(marker)!r}).write_text('escaped')\n")
            program = ("import subprocess,sys,pathlib\n"
                       "p=subprocess.Popen([sys.executable, '-c', " + repr(payload) + "], "
                       "stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)\n"
                       "pathlib.Path(" + repr(str(ready)) + ").write_text(str(p.pid))\n")
            result = run_isolated_worker([sys.executable, '-c', program], cwd=Path(tmp), timeout=5)
            self.assertEqual(result.returncode, 0)
            self.assertTrue(ready.exists(), 'worker never actually spawned the descendant')
            trigger.write_text('go')
            time.sleep(1.6)
            self.assertFalse(marker.exists(), 'leader completion left a live descendant')


if __name__ == '__main__':
    unittest.main()
