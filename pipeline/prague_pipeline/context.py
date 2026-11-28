"""Stage context: area, paths, logger and the report a stage returns (see the prague-data skill)."""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from pathlib import Path

from .areas import AREAS, DATA_BUILD, DATA_RAW, PROCESSING_CRS, Area

LOG = logging.getLogger("pp")


@dataclass(frozen=True)
class Paths:
    """`raw/<source>/` is shared by all areas; `build/<area>/<stage>/` is per area."""

    area: str
    raw_root: Path = DATA_RAW
    build_root: Path = DATA_BUILD

    def raw(self, source: str) -> Path:
        p = self.raw_root / source
        p.mkdir(parents=True, exist_ok=True)
        return p

    def build(self, stage: str) -> Path:
        return self.build_root / self.area / stage

    def area_root(self) -> Path:
        return self.build_root / self.area


@dataclass
class StageReport:
    counts: dict[str, object] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)
    # output file name -> content hash (filled by io helpers; used for determinism checks)
    outputs: dict[str, str] = field(default_factory=dict)


@dataclass
class Context:
    area: Area
    paths: Paths
    log: logging.Logger = LOG
    crs: str = PROCESSING_CRS
    # raw input file (relative to raw root) -> sha256, recorded by fetch helpers
    inputs: dict[str, str] = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    @classmethod
    def for_area(cls, name: str, *, raw_root: Path = DATA_RAW, build_root: Path = DATA_BUILD) -> Context:
        return cls(AREAS[name], Paths(name, raw_root, build_root))

    def out(self, stage: str) -> Path:
        p = self.paths.build(stage)
        p.mkdir(parents=True, exist_ok=True)
        return p

    def warn(self, msg: str) -> None:
        self.log.warning(msg)
        self.warnings.append(msg)
