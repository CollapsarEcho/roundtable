"""Bounded local model processes. External delegated jobs are never registered."""
import os
import queue
import selectors
import signal
import subprocess
import threading
import time
from contextlib import contextmanager, suppress

if os.name == "nt":
    import win_native

KILL = getattr(signal, "SIGKILL", signal.SIGTERM)


class Stopped(Exception):
    pass


_slots = threading.BoundedSemaphore(4)
_children = set()
_lock = threading.Lock()
GRACE = 1.5


def kill_group(proc, sig):
    if os.name == "nt":
        with _lock:
            if proc in _children:
                win_native.terminate(proc.job, 1)
        return
    with suppress(ProcessLookupError, PermissionError):
        os.killpg(proc.pid, sig)


def kill_all_children():
    with _lock:
        children = list(_children)
    for proc in children:
        kill_group(proc, KILL)
    for proc in children:
        with suppress(subprocess.TimeoutExpired):
            proc.wait(timeout=0.5)


@contextmanager
def owned_process(cmd, **kwargs):
    if os.name == "nt":
        proc = subprocess.Popen(win_native.command(cmd), creationflags=subprocess.CREATE_NO_WINDOW, **kwargs)
        try:
            proc.job = win_native.job(proc)
        except OSError:
            with proc:
                proc.kill()
            raise
    else:
        proc = subprocess.Popen(cmd, start_new_session=True, **kwargs)
    with _lock:
        _children.add(proc)
    try:
        yield proc
    finally:
        if proc.poll() is None:
            kill_group(proc, KILL)
            with suppress(subprocess.TimeoutExpired):
                proc.wait(timeout=1)
        with _lock:
            _children.discard(proc)
            if os.name == "nt":
                win_native.close(proc.job)
        for pipe in (proc.stdin, proc.stdout, proc.stderr):
            if pipe:
                with suppress(BrokenPipeError):
                    pipe.close()


def run(cmd, cwd, payload, register, stopped, consume):
    """Run one provider with bounded concurrency, including when a turn is cancelled."""
    while not _slots.acquire(timeout=0.1):
        if stopped():
            raise Stopped()
    try:
        if stopped():
            raise Stopped()
        with owned_process(cmd, cwd=cwd, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                           stderr=subprocess.PIPE, bufsize=-1 if os.name == "nt" else 0) as proc:
            register(proc)
            try:
                if os.name == "nt":
                    return _windows_pump(proc, payload, stopped, consume)
                return _pump(proc, memoryview(payload), stopped, consume)
            finally:
                register(None)
    finally:
        _slots.release()


def windows_lines(proc, stopped, timeout=None):
    """Windows selectors accept sockets only. Drain both pipes while the caller handles events."""
    events = queue.Queue()

    def read(pipe):
        try:
            with suppress(OSError, ValueError):  # Cancellation closes both streams.
                for line in pipe:
                    events.put((line, pipe is proc.stderr))
        finally:
            events.put(None)

    pipes = [pipe for pipe in (proc.stdout, proc.stderr) if pipe]
    for pipe in pipes:
        threading.Thread(target=read, args=(pipe,), daemon=True).start()
    remaining = len(pipes)
    end = time.monotonic() + timeout if timeout else None
    drained = None
    while remaining or proc.poll() is None:
        if stopped():
            raise Stopped()
        if end and time.monotonic() >= end:
            return
        if drained is None and proc.poll() is not None:
            drained = time.monotonic() + GRACE
        try:
            event = events.get(timeout=0.1)
        except queue.Empty:
            if drained and time.monotonic() >= drained:
                return
        else:
            if event is None:
                remaining -= 1
            else:
                yield event


def _windows_pump(proc, payload, stopped, consume):
    def feed():
        with suppress(OSError, ValueError), proc.stdin:
            proc.stdin.write(payload)

    threading.Thread(target=feed, daemon=True).start()
    for line, stderr in windows_lines(proc, stopped):
        consume(line, stderr)
    return proc.returncode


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
