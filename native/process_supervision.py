"""Bounded, one-job process-tree supervision for the *experimental* OCP worker.

This is failure containment for trusted local projects, NOT a security sandbox.
POSIX descendants inherit a private session; timeout and successful worker exit
both reap any remaining group members. Windows uses taskkill /T on timeout;
the pinned one-shot CLI additionally enters a kill-on-close Job Object before
spawning a child. Direct Python library callers do not opt into that process-
lifetime contract. This remains process containment, not a security sandbox.
"""
from __future__ import annotations

import os
import signal
import subprocess
import threading
from pathlib import Path
from typing import Sequence

MAX_DIAGNOSTIC_BYTES = 4096
_windows_supervisor_job = None
_windows_job_lock = threading.Lock()


def contain_one_shot_supervisor() -> None:
    """Bind the Windows one-shot CLI's lifetime to all its future descendants.

    The supervisor enters an unnamed, non-inheritable kill-on-close job before
    creating any native worker. Child membership is inherited atomically by
    Windows process creation; there is no assign-after-spawn escape window.
    The supervisor owns the sole job handle until OS process teardown. Closing
    it during Python cleanup would kill the supervisor before its JSON flush.

    Call only from a disposable CLI process, never from an embedded application
    or an arbitrary long-lived Python host. Unsupported job nesting fails shut.
    https://learn.microsoft.com/windows/win32/procthread/job-objects
    """
    if os.name != 'nt':
        return
    global _windows_supervisor_job
    with _windows_job_lock:
        if _windows_supervisor_job is not None:
            return
        import ctypes
        from ctypes import wintypes

        class BasicLimits(ctypes.Structure):
            _fields_ = [('PerProcessUserTimeLimit', ctypes.c_longlong),
                        ('PerJobUserTimeLimit', ctypes.c_longlong),
                        ('LimitFlags', wintypes.DWORD),
                        ('MinimumWorkingSetSize', ctypes.c_size_t),
                        ('MaximumWorkingSetSize', ctypes.c_size_t),
                        ('ActiveProcessLimit', wintypes.DWORD),
                        ('Affinity', ctypes.c_size_t),
                        ('PriorityClass', wintypes.DWORD),
                        ('SchedulingClass', wintypes.DWORD)]

        class IoCounters(ctypes.Structure):
            _fields_ = [(name, ctypes.c_ulonglong) for name in (
                'ReadOperationCount', 'WriteOperationCount', 'OtherOperationCount',
                'ReadTransferCount', 'WriteTransferCount', 'OtherTransferCount')]

        class ExtendedLimits(ctypes.Structure):
            _fields_ = [('BasicLimitInformation', BasicLimits), ('IoInfo', IoCounters),
                        ('ProcessMemoryLimit', ctypes.c_size_t), ('JobMemoryLimit', ctypes.c_size_t),
                        ('PeakProcessMemoryUsed', ctypes.c_size_t), ('PeakJobMemoryUsed', ctypes.c_size_t)]

        kernel = ctypes.WinDLL('kernel32', use_last_error=True)
        kernel.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
        kernel.CreateJobObjectW.restype = wintypes.HANDLE
        kernel.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
        kernel.SetInformationJobObject.restype = wintypes.BOOL
        kernel.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
        kernel.AssignProcessToJobObject.restype = wintypes.BOOL
        kernel.GetCurrentProcess.argtypes = []
        kernel.GetCurrentProcess.restype = wintypes.HANDLE
        kernel.CloseHandle.argtypes = [wintypes.HANDLE]
        kernel.CloseHandle.restype = wintypes.BOOL
        handle = kernel.CreateJobObjectW(None, None)
        if not handle:
            raise ctypes.WinError(ctypes.get_last_error())
        limits = ExtendedLimits()
        limits.BasicLimitInformation.LimitFlags = 0x00002000  # KILL_ON_JOB_CLOSE, no breakaway.
        if not kernel.SetInformationJobObject(handle, 9, ctypes.byref(limits), ctypes.sizeof(limits)):
            error = ctypes.get_last_error()
            kernel.CloseHandle(handle)
            raise ctypes.WinError(error)
        if not kernel.AssignProcessToJobObject(handle, kernel.GetCurrentProcess()):
            error = ctypes.get_last_error()
            kernel.CloseHandle(handle)
            raise ctypes.WinError(error)
        # Deliberately retain the raw OS handle. Do not register an atexit close:
        # normal or forced process teardown must perform the final close.
        _windows_supervisor_job = handle


def _stop_tree(worker: subprocess.Popen[bytes]) -> None:
    if os.name == 'posix':
        try:
            os.killpg(worker.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass  # All members have already exited.
    elif os.name == 'nt' and worker.poll() is None:
        # CREATE_NEW_PROCESS_GROUP alone does not kill descendants on Windows.
        try:
            subprocess.run(['taskkill', '/PID', str(worker.pid), '/T', '/F'],
                           stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           timeout=3, check=False)
        except (OSError, subprocess.TimeoutExpired):
            pass
    if worker.poll() is None:
        worker.kill()


def run_isolated_worker(args: Sequence[str], *, cwd: Path, timeout: float) -> subprocess.CompletedProcess[bytes]:
    """Execute once, capture only the last 4096 stderr bytes, and kill on deadline.

    The parent never accumulates arbitrary output in RAM. The worker writes its
    real results to bounded private files, not to stdout. On POSIX, even a
    successful leader cannot leave its own descendants running after return.
    """
    flags = subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0
    worker = subprocess.Popen(args, cwd=cwd, stdin=subprocess.DEVNULL,
                              stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
                              start_new_session=(os.name == 'posix'), creationflags=flags)
    tail = bytearray()

    def drain_stderr() -> None:
        assert worker.stderr is not None
        while True:
            chunk = worker.stderr.read(4096)
            if not chunk:
                break
            tail.extend(chunk)
            del tail[:-MAX_DIAGNOSTIC_BYTES]

    reader = threading.Thread(target=drain_stderr, name='intuit3d-kernel-stderr', daemon=True)
    reader.start()
    timed_out = False
    try:
        worker.wait(timeout=timeout)
    except subprocess.TimeoutExpired:
        timed_out = True
    finally:
        _stop_tree(worker)
        # POSIX parent is reaped after descendants are killed; no zombies.
        try:
            worker.wait(timeout=3)
        except subprocess.TimeoutExpired:
            _stop_tree(worker)
            worker.wait()
        reader.join(timeout=3)
        if worker.stderr is not None:
            worker.stderr.close()
    if timed_out:
        raise subprocess.TimeoutExpired(args, timeout)
    return subprocess.CompletedProcess(args, worker.returncode, b'', bytes(tail))
