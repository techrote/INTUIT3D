"""Test-only observation of the actual native child; never fabricates geometry.

The probe binds a PID to its OS process creation identity and executable. Fault
injection may terminate only that same observed process, preventing PID reuse
from directing cleanup at an unrelated application.
"""
from __future__ import annotations

import argparse
import ctypes
import hashlib
import json
import os
from pathlib import Path
import signal
import sys
import time


def _windows_handle(pid: int, terminate: bool = False):
    from ctypes import wintypes
    kernel = ctypes.WinDLL('kernel32', use_last_error=True)
    kernel.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    kernel.OpenProcess.restype = wintypes.HANDLE
    kernel.CloseHandle.argtypes = [wintypes.HANDLE]
    kernel.CloseHandle.restype = wintypes.BOOL
    kernel.GetExitCodeProcess.argtypes = [wintypes.HANDLE, ctypes.POINTER(wintypes.DWORD)]
    kernel.GetExitCodeProcess.restype = wintypes.BOOL
    kernel.GetProcessTimes.argtypes = [wintypes.HANDLE, *([ctypes.POINTER(wintypes.FILETIME)] * 4)]
    kernel.GetProcessTimes.restype = wintypes.BOOL
    kernel.QueryFullProcessImageNameW.argtypes = [wintypes.HANDLE, wintypes.DWORD, wintypes.LPWSTR, ctypes.POINTER(wintypes.DWORD)]
    kernel.QueryFullProcessImageNameW.restype = wintypes.BOOL
    kernel.TerminateProcess.argtypes = [wintypes.HANDLE, wintypes.UINT]
    kernel.TerminateProcess.restype = wintypes.BOOL
    kernel.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    kernel.WaitForSingleObject.restype = wintypes.DWORD
    access = 0x1000 | (0x0001 | 0x100000 if terminate else 0)
    handle = kernel.OpenProcess(access, False, pid)
    if not handle:
        error = ctypes.get_last_error()
        if error in (87, 1168):
            return kernel, None
        raise ctypes.WinError(error)
    return kernel, handle


def _windows_identity(kernel, handle, pid: int) -> dict:
    from ctypes import wintypes
    code = wintypes.DWORD()
    times = [wintypes.FILETIME() for _ in range(4)]
    if not kernel.GetExitCodeProcess(handle, ctypes.byref(code)):
        raise ctypes.WinError(ctypes.get_last_error())
    if not kernel.GetProcessTimes(handle, *(ctypes.byref(item) for item in times)):
        raise ctypes.WinError(ctypes.get_last_error())
    token = str((times[0].dwHighDateTime << 32) | times[0].dwLowDateTime)
    result = {'pid': pid, 'running': code.value == 259, 'creationToken': token, 'exitCode': code.value}
    if result['running']:
        size = wintypes.DWORD(32768)
        buffer = ctypes.create_unicode_buffer(size.value)
        if not kernel.QueryFullProcessImageNameW(handle, 0, buffer, ctypes.byref(size)):
            raise ctypes.WinError(ctypes.get_last_error())
        result['imagePath'] = buffer.value
    return result


def process_identity(pid: int) -> dict:
    if os.name == 'nt':
        kernel, handle = _windows_handle(pid)
        if not handle:
            return {'pid': pid, 'running': False, 'absent': True}
        try:
            return _windows_identity(kernel, handle, pid)
        finally:
            kernel.CloseHandle(handle)
    if sys.platform.startswith('linux'):
        try:
            data = Path(f'/proc/{pid}/stat').read_text()
            fields = data[data.rfind(')') + 2:].split()
            running = fields[0] not in ('Z', 'X')
            result = {'pid': pid, 'running': running, 'creationToken': fields[19]}
            if running:
                result['imagePath'] = os.readlink(f'/proc/{pid}/exe')
            return result
        except FileNotFoundError:
            return {'pid': pid, 'running': False, 'absent': True}
    raise RuntimeError('actual OS process identity observer supports Windows and Linux only')


def same_process(observed: dict, token: str, expected_image: Path) -> bool:
    return (observed.get('running', False) and observed.get('creationToken') == token
            and expected_image.samefile(observed['imagePath']))


def terminate_owned(pid: int, token: str, expected_image: Path) -> dict:
    if os.name == 'nt':
        kernel, handle = _windows_handle(pid, terminate=True)
        if not handle:
            return {'pid': pid, 'running': False, 'absent': True, 'terminated': False}
        try:
            before = _windows_identity(kernel, handle, pid)
            if not before['running']:
                return {**before, 'terminated': False}
            if not same_process(before, token, expected_image):
                raise RuntimeError('refusing to terminate a reused PID or different executable')
            if not kernel.TerminateProcess(handle, 86):
                raise ctypes.WinError(ctypes.get_last_error())
            if kernel.WaitForSingleObject(handle, 3000) != 0:
                raise RuntimeError('owned process did not terminate within three seconds')
            return {'before': before, 'after': _windows_identity(kernel, handle, pid), 'terminated': True}
        finally:
            kernel.CloseHandle(handle)
    before = process_identity(pid)
    if not before['running']:
        return {**before, 'terminated': False}
    if not same_process(before, token, expected_image):
        raise RuntimeError('refusing to terminate a reused PID or different executable')
    os.kill(pid, signal.SIGKILL)
    deadline = time.monotonic() + 3
    after = process_identity(pid)
    while after['running'] and time.monotonic() < deadline:
        time.sleep(.01)
        after = process_identity(pid)
    if after['running']:
        raise RuntimeError('owned process did not terminate within three seconds')
    return {'before': before, 'after': after, 'terminated': True}


def observe_supervisor() -> int:
    """Run the real bridge, observing only the actual pinned worker spawn."""
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    import occt8_bridge
    import process_supervision
    expected = Path(sys.argv[sys.argv.index('--worker') + 1]).resolve()
    marker = Path(os.environ['INTUIT3D_NATIVE_PROCESS_OBSERVATION'])
    original_popen = process_supervision.subprocess.Popen

    def observed_popen(args, **kwargs):
        child = original_popen(args, **kwargs)
        if Path(args[0]).resolve() == expected:
            identity = process_identity(child.pid)
            if not identity['running'] or not expected.samefile(identity['imagePath']):
                child.wait(timeout=5)
                raise RuntimeError('actual native child was not live at its observation boundary')
            wire = Path(args[1])
            observation = {**identity, 'cwd': str(kwargs['cwd']), 'arguments': list(args),
                           'canonicalRequestSha256': hashlib.sha256(wire.read_bytes()).hexdigest(),
                           'nativeExecutableSha256': hashlib.sha256(expected.read_bytes()).hexdigest()}
            temporary = marker.with_suffix('.pending')
            temporary.write_text(json.dumps(observation), encoding='utf-8')
            temporary.replace(marker)
        return child

    process_supervision.subprocess.Popen = observed_popen
    return occt8_bridge.main()


def main() -> int:
    if '--worker' in sys.argv:
        return observe_supervisor()
    parser = argparse.ArgumentParser()
    parser.add_argument('action', choices=('probe', 'terminate'))
    parser.add_argument('--pid', type=int, required=True)
    parser.add_argument('--creation-token', required=True)
    parser.add_argument('--image', type=Path, required=True)
    parser.add_argument('--wait-ms', type=int, default=0)
    args = parser.parse_args()
    if args.pid <= 0 or not 0 <= args.wait_ms <= 3000:
        raise ValueError('invalid bounded observation arguments')
    if args.action == 'terminate':
        result = terminate_owned(args.pid, args.creation_token, args.image)
    else:
        deadline = time.monotonic() + args.wait_ms / 1000
        result = process_identity(args.pid)
        while result['running'] and time.monotonic() < deadline:
            if not same_process(result, args.creation_token, args.image):
                raise RuntimeError('native observation PID changed identity')
            time.sleep(.01)
            result = process_identity(args.pid)
        result['ownedProcessRunning'] = same_process(result, args.creation_token, args.image)
    print(json.dumps(result))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
