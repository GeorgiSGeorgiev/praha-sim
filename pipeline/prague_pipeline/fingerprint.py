"""What a stage's output was made of, so that a stale one is never taken for fresh.

A built stage's report holds its fingerprint: the code it can reach (every module of this package
it imports, at any depth, and the package's data files those name), the curated files it names or
opens, its raw inputs, uv.lock, and the fingerprints of the stages it was built on. `id` is a hash
of all of it, so the same inputs give the same id on any machine. Python is compared as a syntax
tree: comments and layout do not count. When in doubt a stage counts as stale.

Stages do not import this module: changing it does not put anything out of date.
"""

from __future__ import annotations

import ast
import hashlib
import json
import os
import sys
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType

from .areas import DATA_BUILD, DATA_CURATED
from .context import Context
from .io import REPORT, read_json

PKG = Path(__file__).resolve().parent
CACHE = DATA_BUILD / ".sources-cache.json"
PARSER = f"1-{sys.version_info.major}.{sys.version_info.minor}"  # raise the 1 if _parse changes
TEXT = {".yaml", ".yml", ".json", ".csv", ".txt", ".geojson", ".md", ".svg"}
LOCKFILE = PKG.parent / "uv.lock"
KEY = "fingerprint"
FRESH, STALE, UNKNOWN, MISSING = "fresh", "stale", "unknown", "missing"


def _sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def _text_sha(path: Path) -> str:
    return _sha(path.read_bytes().replace(b"\r\n", b"\n"))  # the same on Windows and in CI


def _load(path: Path) -> dict:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _save(path: Path, entries: dict) -> None:
    newest = dict(list(entries.items())[-1500:])  # (old versions of files fall out)
    path.parent.mkdir(parents=True, exist_ok=True)
    part = path.with_name(f"{path.name}.{os.getpid()}")
    part.write_text(json.dumps(newest), encoding="utf-8")
    part.replace(path)


def _file_sha(path: Path) -> str:
    """As the fetch helpers record a raw input (fetch/common.py): the first 16 of its sha256."""
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()[:16]


@dataclass
class _Module:
    path: Path
    sha: str
    imports: set[str] = field(default_factory=set)
    literals: set[str] = field(default_factory=set)


class Sources:
    """One look at the code and the curated files. Take it before the stages run: a file edited while
    a stage runs then reads as changed afterwards.

    `cache` keeps what was parsed (by the file's own hash). Curated text files are hashed now, other
    files (hundreds of MB of recordings that no stage reads) only when a stage asks for them.
    """

    def __init__(
        self,
        pkg: Path = PKG,
        curated: Path = DATA_CURATED,
        lockfile: Path = LOCKFILE,
        cache: Path | None = CACHE,
    ):
        self.pkg, self.curated_dir = pkg, curated
        self.lock = _text_sha(lockfile) if lockfile.exists() else ""
        self.modules: dict[str, _Module] = {}
        self.data: dict[str, Path] = {}  # data files of the package, by file name
        self._cache = _load(cache) if cache and pkg == PKG else {}
        parsed = len(self._cache)
        for p in sorted(pkg.rglob("*")):
            if not p.is_file() or "__pycache__" in p.parts:
                continue
            if p.suffix == ".py":
                name, mod = self._parse(p)
                self.modules[name] = mod
            else:
                self.data[p.name] = p
        if cache and pkg == PKG and len(self._cache) != parsed:
            _save(cache, self._cache)
        self.curated: dict[str, str | None] = {}
        for p in sorted(curated.rglob("*")) if curated.exists() else []:
            if p.is_file():
                rel = p.relative_to(curated).as_posix()
                self.curated[rel] = _text_sha(p) if p.suffix in TEXT else None

    def _parse(self, path: Path) -> tuple[str, _Module]:
        parts = list(path.relative_to(self.pkg).with_suffix("").parts)
        is_package = parts[-1] == "__init__"
        parts = [self.pkg.name, *(parts[:-1] if is_package else parts)]
        name = ".".join(parts)
        text = path.read_bytes().replace(b"\r\n", b"\n")
        key = f"{PARSER}:{name}:{_sha(text)}"
        kept = self._cache.get(key)
        if kept:
            return name, _Module(path, kept[0], set(kept[1]), set(kept[2]))
        tree = ast.parse(text)
        mod = _Module(path, _sha(ast.dump(tree).encode()))
        package = parts if is_package else parts[:-1]
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                mod.imports.update(a.name for a in node.names)
            elif isinstance(node, ast.ImportFrom):
                base = package[: len(package) - node.level + 1] if node.level else []
                target = ".".join(base + ([node.module] if node.module else []))
                mod.imports.add(target)
                mod.imports.update(f"{target}.{a.name}" for a in node.names)
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                mod.literals.add(node.value)
                if node.value.startswith(f"{self.pkg.name}."):
                    mod.imports.add(node.value)  # (importlib.import_module of a stage)
        self._cache[key] = [mod.sha, sorted(mod.imports), sorted(mod.literals)]
        return name, mod

    def closure(self, module: str) -> list[str]:
        """The module and all of this package it reaches by imports, their packages included."""
        seen: set[str] = set()
        todo = [module]
        while todo:
            name = todo.pop()
            if name in seen or name not in self.modules:
                continue
            seen.add(name)
            todo.extend(self.modules[name].imports)
            todo.append(name.rpartition(".")[0])
        return sorted(seen)

    def literals(self, module: str) -> set[str]:
        return {s for m in self.closure(module) for s in self.modules[m].literals}

    def code(self, module: str) -> dict[str, str]:
        out = {}
        for m in self.closure(module):
            out[self.modules[m].path.relative_to(self.pkg).as_posix()] = self.modules[m].sha
        for s in self.literals(module) & set(self.data):
            out[self.data[s].relative_to(self.pkg).as_posix()] = _text_sha(self.data[s])
        return dict(sorted(out.items()))

    def stems(self, module: str) -> set[str]:
        """Curated names the code mentions: `landmarks` for landmarks.yaml, landmarks.L1.yaml, ..."""
        known = {rel.split("/")[0].split(".")[0] for rel in self.curated}
        said = {s.split(".")[0] for s in self.literals(module)}
        return known & said

    def curated_of(self, stems: set[str]) -> dict[str, str]:
        out = {}
        for r, h in self.curated.items():
            if r.split("/")[0].split(".")[0] in stems:
                out[r] = h or _text_sha(self.curated_dir / r)
        return out


def module_name(mod: ModuleType) -> str:
    return getattr(mod, "__name__", "")  # (a stage made up by a test has none: it has no code)


_opened: set[str] | None = None
_hooked = False


def _audit(event: str, args: tuple) -> None:
    if _opened is not None and event == "open" and args and isinstance(args[0], str):
        _opened.add(args[0])


@contextmanager
def record_opens(directory: Path):
    """The curated names opened while a stage runs (those a name put together at run time hides)."""
    global _opened, _hooked
    if not _hooked:
        sys.addaudithook(_audit)
        _hooked = True
    found: set[str] = set()
    _opened = set()
    try:
        yield found
    finally:
        root = directory.resolve()
        for f in _opened:
            try:
                rel = Path(f).resolve().relative_to(root)
            except (ValueError, OSError):
                continue
            if rel.parts:
                found.add(rel.parts[0].split(".")[0])
        _opened = None


def raw_entry(ctx: Context, rel: str, sha: str) -> list:
    try:
        st = (ctx.paths.raw_root / rel).stat()
    except OSError:
        return [sha, None, None]
    return [sha, st.st_size, st.st_mtime_ns]


def identity(fp: dict) -> str:
    parts = {k: fp[k] for k in ("code", "curated", "deps", "lock")}
    parts["raw"] = {k: v[0] for k, v in fp["raw"].items()}
    parts["touched"] = fp.get("touched", "")
    return _sha(json.dumps(parts, sort_keys=True).encode())


def report_of(ctx: Context, stage: str) -> dict | None:
    p = ctx.paths.build(stage) / REPORT
    return read_json(p) if p.exists() else None


def id_of(ctx: Context, stage: str) -> str | None:
    rep = report_of(ctx, stage)
    return ((rep or {}).get(KEY) or {}).get("id")


@dataclass
class State:
    name: str
    state: str
    reasons: list[str] = field(default_factory=list)

    def __str__(self) -> str:
        return f"{self.name:<22} {self.state:<8} {'; '.join(self.reasons)}".rstrip()


def _differ(was: dict, now: dict, what: str) -> list[str]:
    names = sorted(k for k in was.keys() | now.keys() if was.get(k) != now.get(k))
    if not names:
        return []
    more = f" and {len(names) - 4} more" if len(names) > 4 else ""
    return [f"{what} changed: {', '.join(names[:4])}{more}"]


def _raw_changed(ctx: Context, raw: dict) -> list[str]:
    """A raw file that is gone does not count: the output was made of what was there, and CI drops
    some. One whose size or time differ is read again and compared."""
    bad = []
    for rel, (sha, size, mtime) in raw.items():
        path = ctx.paths.raw_root / rel
        if not path.exists():
            continue
        st = path.stat()
        if (st.st_size, st.st_mtime_ns) != (size, mtime) and _file_sha(path) != sha:
            bad.append(rel)
    return [f"raw input changed: {', '.join(bad[:4])}"] if bad else []


def state_of(ctx: Context, name: str, mod: ModuleType, sources: Sources, above: dict[str, State]) -> State:
    """`above` holds the states of the stages before it."""
    rep = report_of(ctx, name)
    if rep is None:
        return State(name, MISSING, ["not built"])
    fp = rep.get(KEY)
    if not fp:
        return State(name, UNKNOWN, ["built without a fingerprint (rebuild, or `pp adopt`)"])
    module = module_name(mod)
    why = _differ(fp["code"], sources.code(module), "code")
    stems = sources.stems(module) | set(fp.get("stems", []))
    why += _differ(fp["curated"], sources.curated_of(stems), "curated")
    if fp["lock"] != sources.lock:
        why.append("uv.lock changed")
    why += _raw_changed(ctx, fp["raw"])
    for dep in getattr(mod, "DEPENDS", []):
        up = above.get(dep)
        if up is None or up.state != FRESH:
            why.append(f"{dep} is {up.state if up else MISSING}")
        elif fp["deps"].get(dep) != id_of(ctx, dep):
            why.append(f"{dep} was built anew since")
    return State(name, STALE if why else FRESH, why)


def states(
    ctx: Context, stages: dict[str, ModuleType], order: list[str], sources: Sources
) -> dict[str, State]:
    out: dict[str, State] = {}
    for name in order:
        out[name] = state_of(ctx, name, stages[name], sources, out)
    return out
