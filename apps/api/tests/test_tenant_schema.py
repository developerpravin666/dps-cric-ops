from __future__ import annotations

import pytest

from app.core.config import get_settings
from app.core.tenant_schema import slug_to_schema_name, validate_schema_name


def test_slug_to_schema_name_normalizes_safely() -> None:
    assert slug_to_schema_name("demo-club") == "tenant_demo_club"
    assert slug_to_schema_name("Star Turf Arena 1!") == "tenant_star_turf_arena_1"


@pytest.mark.parametrize("bad_schema", ["", "tenant; DROP SCHEMA public;", "1invalid", "BadCaps"])
def test_validate_schema_name_rejects_unsafe_values(bad_schema: str) -> None:
    with pytest.raises(ValueError):
        validate_schema_name(bad_schema)


def test_default_superadmin_credentials_loaded_from_config() -> None:
    settings = get_settings()
    assert settings.superadmin_email
    assert settings.superadmin_password
    assert settings.superadmin_full_name
