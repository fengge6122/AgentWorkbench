"""ASGI wrapper: same app, but SQLite opened with WAL + busy_timeout=30s.

Used only by exp4 to measure whether the default SQLite settings explain the
"database is locked" 500s seen under concurrent writes. The upstream repo is
not modified; this wrapper monkeypatches app.services.container.create_engine
before the app is imported.
"""
import os
import sys
from pathlib import Path

_P1 = Path(__file__).resolve().parents[1]
REPO = Path(os.environ.get("ADAPTIVE_RAG_REPO") or (_P1 / "source" if (_P1 / "source" / "app").is_dir() else _P1))
sys.path.insert(0, str(REPO))

from sqlalchemy import event  # noqa: E402

import app.repositories.db as dbmod  # noqa: E402

_orig_create_engine = dbmod.create_engine


def create_engine(settings):
    engine = _orig_create_engine(settings)
    if settings.use_sqlite:
        @event.listens_for(engine.sync_engine, "connect")
        def _on_connect(dbapi_conn, _rec):  # pragma: no cover - server side
            cur = dbapi_conn.cursor()
            cur.execute("PRAGMA journal_mode=WAL")
            cur.execute("PRAGMA busy_timeout=30000")
            cur.close()
    return engine


dbmod.create_engine = create_engine
import app.services.container as container_mod  # noqa: E402

container_mod.create_engine = create_engine

from app.asgi import app  # noqa: E402,F401
