"""Windows handles for the local server. Imported only on Windows."""
import ctypes as ct
from ctypes import wintypes as w
import msvcrt
import os
from contextlib import contextmanager, ExitStack
from pathlib import Path


def find_binary(name):
    """Resolve native installs and the official npm packages without running a command shell."""
    path = Path(name).expanduser()
    if path.is_absolute() or path.parent != Path("."):
        if path.suffix.lower() == ".exe" and path.is_file():
            return str(path.absolute())
        dirs = [path.absolute().parent]
    else:
        dirs = [Path(p.strip('"')) for p in os.get_exec_path() if Path(p.strip('"')).is_absolute()]
        dirs.append(Path.home() / ".local/bin")
        for variable, folder in (("APPDATA", "npm"), ("LOCALAPPDATA", "Microsoft/WinGet/Links")):
            if os.environ.get(variable):
                dirs.append(Path(os.environ[variable]) / folder)
    stem = path.stem.lower() if path.suffix.lower() in (".exe", ".cmd", ".ps1") else path.name
    scripts = {"codex": ["@openai/codex/bin/codex.js"],
               "claude": ["@anthropic-ai/claude-code/bin/claude.exe", "@anthropic-ai/claude-code/cli.js"]}
    for folder in dict.fromkeys(dirs):
        executable = folder / (stem + ".exe")
        if executable.is_file():
            return str(executable)
        for script in scripts.get(stem, []):
            entry = folder / "node_modules" / script
            if entry.is_file() and (entry.suffix == ".exe" or find_binary("node")):
                return str(entry)


def command(args):
    if args[0].lower().endswith(".js"):
        return [find_binary("node"), *args]
    return args


kernel = ct.WinDLL("kernel32", use_last_error=True)
security = ct.WinDLL("advapi32", use_last_error=True)


def api(dll, name, result, *args):
    func = getattr(dll, name)
    func.argtypes, func.restype = args, result
    return func


close = api(kernel, "CloseHandle", w.BOOL, w.HANDLE)
create_file = api(kernel, "CreateFileW", w.HANDLE, w.LPCWSTR, w.DWORD, w.DWORD, w.LPVOID, w.DWORD, w.DWORD, w.HANDLE)
file_info = api(kernel, "GetFileInformationByHandleEx", w.BOOL, w.HANDLE, ct.c_int, w.LPVOID, w.DWORD)
get_security = api(security, "GetSecurityInfo", w.DWORD, w.HANDLE, ct.c_int, w.DWORD, w.LPVOID, w.LPVOID,
                   w.LPVOID, w.LPVOID, w.LPVOID)
sid_length = api(security, "GetLengthSid", w.DWORD, w.LPVOID)
free = api(kernel, "LocalFree", w.HANDLE, w.HANDLE)


def owner(handle):
    """Compare the report owner with the owner of the private reports directory."""
    sid, descriptor = w.LPVOID(), w.LPVOID()
    error = get_security(handle, 1, 1, ct.byref(sid), None, None, None, ct.byref(descriptor))
    if error:
        raise ct.WinError(error)
    try:
        if not sid.value:
            raise PermissionError("Missing owner")
        return ct.string_at(sid, sid_length(sid))
    finally:
        free(descriptor)


def open_handle(path, *, directory=False, lock=False):
    # Open the entry itself. Denying delete sharing pins it against renames during traversal.
    flags = 0x00200000 | (0x02000000 if directory else 0)  # OPEN_REPARSE_POINT, BACKUP_SEMANTICS
    access = 0x20080 if directory else 0x80000000  # READ_CONTROL | FILE_READ_ATTRIBUTES, GENERIC_READ
    handle = create_file(str(path), access, 0 if lock else 3, None, 4 if lock else 3, flags, None)
    if handle == w.HANDLE(-1).value:
        raise ct.WinError(ct.get_last_error())
    try:
        info = (w.DWORD * 2)()
        if not file_info(handle, 9, info, ct.sizeof(info)):  # FileAttributeTagInfo
            raise ct.WinError(ct.get_last_error())
        if info[0] & 0x400 or bool(info[0] & 0x10) != directory:
            raise PermissionError("Expected a regular local entry.")
        return handle
    except BaseException:
        close(handle)
        raise


def child(parent, name):
    # Only one ordinary component. In particular exclude drives, alternate streams and devices.
    if (not name or name.endswith((".", " ")) or any(c in name for c in "/\\:\0")
            or (os.path.isreserved(name) if hasattr(os.path, "isreserved") else Path(name).is_reserved())):
        raise PermissionError("Invalid local filename.")
    return parent / name


@contextmanager
def folder(root, relative):
    with ExitStack() as stack:
        path = Path(root)
        stack.callback(close, open_handle(path, directory=True))
        for part in relative.split("/") if relative else ():
            path = child(path, part)
            stack.callback(close, open_handle(path, directory=True))
        yield path


def read_fd(folder, name, report=False):
    handle = open_handle(child(folder, name))
    try:
        if report:
            directory = open_handle(folder, directory=True)
            try:
                if owner(handle) != owner(directory):
                    raise PermissionError("Report owner differs.")
            finally:
                close(directory)
        return msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
    except BaseException:
        close(handle)
        raise


class JobLimits(ct.Structure):
    # JOBOBJECT_EXTENDED_LIMIT_INFORMATION. Only LimitFlags is set.
    _fields_ = [("times", ct.c_int64 * 2), ("flags", w.DWORD), ("working_set", ct.c_size_t * 2),
                ("active", w.DWORD), ("affinity", ct.c_size_t), ("priority", w.DWORD), ("scheduling", w.DWORD),
                ("io", ct.c_uint64 * 6), ("memory", ct.c_size_t * 4)]


create_job = api(kernel, "CreateJobObjectW", w.HANDLE, w.LPVOID, w.LPCWSTR)
set_limits = api(kernel, "SetInformationJobObject", w.BOOL, w.HANDLE, ct.c_int, w.LPVOID, w.DWORD)
assign = api(kernel, "AssignProcessToJobObject", w.BOOL, w.HANDLE, w.HANDLE)
terminate = api(kernel, "TerminateJobObject", w.BOOL, w.HANDLE, w.UINT)


def job(proc):
    """Give each CLI its own lifetime, including helpers it starts while answering."""
    handle = create_job(None, None)
    if not handle:
        raise ct.WinError(ct.get_last_error())
    limits = JobLimits(flags=0x2000)  # JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE
    if not set_limits(handle, 9, ct.byref(limits), ct.sizeof(limits)) or not assign(handle, int(proc._handle)):
        error = ct.WinError(ct.get_last_error())
        close(handle)
        raise error
    return handle
