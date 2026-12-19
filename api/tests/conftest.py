import os
from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

# Set before the app is imported, because it checks its login settings on import.
os.environ["ENVIRONMENT"] = "local"
os.environ["AUTHENTIK_DISABLE_AUTHENTICATION"] = "true"

from app.db import get_engine, get_session  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Base  # noqa: E402


@pytest.fixture
def session() -> Iterator[Session]:
    """An empty database. Everything the test does, emptying it included, is undone."""
    if "DATABASE_URL" not in os.environ:
        pytest.skip("no database")
    with get_engine().connect() as connection:
        transaction = connection.begin()
        with Session(
            connection,
            join_transaction_mode="create_savepoint",
            expire_on_commit=False,
        ) as session:
            for table in reversed(Base.metadata.sorted_tables):
                session.execute(table.delete())
            session.commit()
            yield session
        transaction.rollback()


@pytest.fixture
def client(session: Session) -> Iterator[TestClient]:
    app.dependency_overrides[get_session] = lambda: session
    yield TestClient(app)
    app.dependency_overrides.clear()
