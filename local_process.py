"""Bounded local model processes on Linux. External delegated jobs are never registered."""
import os
import selectors
import signal
import subprocess
import threading
import time
from contextlib import contextmanager, suppress


class Stopped(Exception):
    pass


_slots = threading.BoundedSemaphore(4)
_children = set()
_lock = threading.Lock()
GRACE = 1.5


def kill_group(proc, sig):
    with suppress(ProcessLookupError, PermissionError):
        os.killpg(proc.pid, sig)


def kill_all_children():
    with _lock:
        children = list(_children)
    for proc in children:
        kill_group(proc, signal.SIGKILL)
    for proc in children:
        with suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=0.5)


@contextmanager
def owned_process(cmd, **kwargs):
    proc = subprocess.Popen(cmd, start_new_session=True, **kwargs)
    with _lock:
        _children.add(proc)
    try:
        yield proc
    finally:
        if proc.poll() is None:
            kill_group(proc, signal.SIGKILL)
            with suppress(subprocess.TimeoutExpired):
                proc.wait(timeout=1)
        for pipe in (proc.stdin, proc.stdout, proc.stderr):
            if pipe:
                pipe.close()
        with _lock:
            _children.discard(proc)


def run(cmd, cwd, payload, register, stopped, consume):
    """One reader handles all three pipes. No blocked readline or feeder threads."""
    while not _slots.acquire(timeout=0.1):
        if stopped():
            raise Stopped()
    try:
        if stopped():
            raise Stopped()
        with owned_process(cmd, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                           stderr=subprocess.PIPE, bufsize=0) as proc:
            register(proc)
            try:
                return _pump(proc, memoryview(payload), stopped, consume)
            finally:
                register(None)
    finally:
        _slots.release()


def _pump(proc, data, stopped, consume):
    buffers = {proc.stdout: bytearray(), proc.stderr: bytearray()}
    deadline = drained = None
    with selectors.DefaultSelector() as selector:
        for pipe in (proc.stdin, proc.stdout, proc.stderr):
            os.set_blocking(pipe.fileno(), False)
            selector.register(pipe, selectors.EVENT_WRITE if pipe is proc.stdin else selectors.EVENT_READ)
        while selector.get_map() or proc.poll() is None:
            if stopped():
                if deadline is None:
                    kill_group(proc, signal.SIGTERM)
                    deadline = time.monotonic() + GRACE
                if time.monotonic() >= deadline:
                    break
            ready = selector.select(0.1)
            if not ready and deadline is None and proc.poll() is not None:
                # A detached helper can keep a descriptor open after the CLI has finished.
                if drained is None:
                    drained = time.monotonic() + GRACE
                if time.monotonic() >= drained:
                    break
            for key, _ in ready:
                pipe = key.fileobj
                if pipe is proc.stdin:
                    try:
                        data = data[os.write(key.fd, data[:65536]):]
                        if data:
                            continue
                    except BlockingIOError:
                        continue
                    except BrokenPipeError:
                        pass
                else:
                    chunk = pipe.read(65536)
                    if chunk is None:
                        continue
                    buf = buffers[pipe]
                    if chunk:
                        buf.extend(chunk)
                        if b"\n" in chunk:
                            *lines, rest = buf.split(b"\n")
                            buffers[pipe] = rest
                            for line in lines:
                                consume(line, pipe is proc.stderr)
                        continue
                    if buf:
                        consume(buf, pipe is proc.stderr)
                selector.unregister(pipe)
                pipe.close()
        if deadline is not None:
            # Descendants can outlive the group leader and retain its descriptors.
            kill_group(proc, signal.SIGKILL)
            raise Stopped()
    return proc.returncode
