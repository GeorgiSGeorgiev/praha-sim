"""Pipeline stages (`NN_name.py`). Each module exposes STAGE, DEPENDS and run(ctx) -> StageReport,
and optionally stats(ctx) -> list[str] for `pp stats`. See the prague-data skill.

Module names start with digits, so they are imported with importlib rather than `import`.
"""

from __future__ import annotations

import importlib
import pkgutil
import re
from types import ModuleType

_NAME = re.compile(r"^\d\d_[a-z0-9_]+$")


def _discover() -> dict[str, ModuleType]:
    found: dict[str, ModuleType] = {}
    for info in pkgutil.iter_modules(__path__):
        if _NAME.match(info.name):
            mod = importlib.import_module(f"{__name__}.{info.name}")
            if getattr(mod, "STAGE", None) != info.name:
                raise RuntimeError(f"stage module {info.name} must set STAGE = {info.name!r}")
            found[info.name] = mod
    return found


def topo_order(stages: dict[str, ModuleType]) -> list[str]:
    """Dependency order; ties are broken by name so the order is deterministic."""
    deps = {name: list(getattr(m, "DEPENDS", [])) for name, m in stages.items()}
    for name, ds in deps.items():
        missing = [d for d in ds if d not in stages]
        if missing:
            raise RuntimeError(f"{name} depends on unknown stage(s): {missing}")
    order: list[str] = []
    done: set[str] = set()
    while len(order) < len(deps):
        ready = sorted(n for n, ds in deps.items() if n not in done and all(d in done for d in ds))
        if not ready:
            raise RuntimeError(f"dependency cycle among: {sorted(set(deps) - done)}")
        order.append(ready[0])
        done.add(ready[0])
    return order


STAGES: dict[str, ModuleType] = _discover()
