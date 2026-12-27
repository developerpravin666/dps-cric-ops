from __future__ import annotations

import pytest

from app.core.bootstrap import ensure_database_exists, validate_db_name


def test_validate_db_name_accepts_safe_identifiers() -> None:
    assert validate_db_name("cricops") == "cricops"
    assert validate_db_name("dps_cric_ops-dev1") == "dps_cric_ops-dev1"


@pytest.mark.parametrize("bad_name", ["", 'cricops"; DROP TABLE users;--', "1bad", "a b", "db$1"])
def test_validate_db_name_rejects_unsafe_identifiers(bad_name: str) -> None:
    with pytest.raises(ValueError):
        validate_db_name(bad_name)


@pytest.mark.asyncio
async def test_ensure_database_exists_skips_sqlite() -> None:
    created = await ensure_database_exists("sqlite+aiosqlite:///:memory:")
    assert created is False
