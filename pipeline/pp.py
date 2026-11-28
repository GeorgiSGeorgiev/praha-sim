"""Shortcut entry point: `uv run pp.py <command>`.

Used instead of the generated `pp.exe` console script, which Windows Smart App Control blocks
on some machines. Equivalent to `uv run python -m prague_pipeline <command>`.
"""

import sys

from prague_pipeline.cli import main

sys.exit(main())
