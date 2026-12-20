"""Compatibility entry point for the original source checkout."""
from aigc_director.cli import inspect_board, main, report

__all__ = ["inspect_board", "main", "report"]

if __name__ == "__main__":
    raise SystemExit(main())
