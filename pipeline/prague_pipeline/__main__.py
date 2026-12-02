import sys

from .cli import main

if __name__ == "__main__":  # the guard lets multiprocessing (spawn) import this module in its workers
    sys.exit(main())
