"""Run Little Muse: python -m littlemuse (serves http://127.0.0.1:8000)."""

from __future__ import annotations

import argparse
import os

import uvicorn


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        prog="python -m littlemuse",
        description="Run the Little Muse server (serves http://127.0.0.1:8000). "
        "Set LITTLEMUSE_PROVIDER=mock for offline demo mode.",
    )
    parser.add_argument(
        "--host",
        default=os.environ.get("HOST", "127.0.0.1"),
        help="host to bind (default: %(default)s)",
    )
    parser.add_argument(
        "--port",
        type=int,
        default=int(os.environ.get("PORT", "8000")),
        help="port to bind (default: %(default)s)",
    )
    args = parser.parse_args(argv)
    print(f"Little Muse ready at http://{args.host}:{args.port} (mock unless META_API_KEY is set)")
    uvicorn.run("littlemuse.app:app", host=args.host, port=args.port)


if __name__ == "__main__":
    main()
