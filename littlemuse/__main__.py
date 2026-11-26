"""Run Little Muse: python -m littlemuse (serves http://127.0.0.1:8000)."""

from __future__ import annotations

import os

import uvicorn


def main() -> None:
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8000"))
    print(f"Little Muse ready at http://{host}:{port} (mock unless META_API_KEY is set)")
    uvicorn.run("littlemuse.app:app", host=host, port=port)


if __name__ == "__main__":
    main()
