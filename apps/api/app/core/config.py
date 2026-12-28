from __future__ import annotations

from functools import lru_cache
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_env: str = "development"
    app_name: str = "DPS CricOps API"
    api_prefix: str = "/api/v1"
    cors_origins: str = "http://localhost:5173,http://localhost:8081"

    database_url: str = "postgresql+asyncpg://postgres:siddhi123456@localhost:5432/cricops"
    database_url_direct: str = "postgresql://postgres:siddhi123456@localhost:5432/cricops"
    db_pool_size: int = 5
    db_max_overflow: int = 5
    auto_migrate_on_startup: bool | None = None

    @property
    def should_auto_migrate(self) -> bool:
        if self.auto_migrate_on_startup is not None:
            return self.auto_migrate_on_startup
        return self.app_env.lower() != "production"

    redis_url: str = ""

    jwt_secret: str = "dev-only-insecure-secret-change-me"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = Field(default=1440, ge=5, le=10080)

    # Default platform superadmin (seeded automatically on first migration/bootstrap)
    superadmin_email: str = "superadmin@cricops.local"
    superadmin_password: str = "SuperAdmin@123!"
    superadmin_full_name: str = "Platform Superadmin"

    booking_hold_ttl_minutes: int = Field(default=10, ge=1, le=60)

    fcm_project_id: str = ""
    fcm_credentials_json: str = ""

    whatsapp_access_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_verify_token: str = "dev-verify-token"
    whatsapp_api_version: str = "v20.0"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def validate_production_secrets(self) -> None:
        if self.app_env.lower() == "production" and (
            not self.jwt_secret or "dev-only" in self.jwt_secret or "change-me" in self.jwt_secret
        ):
            raise RuntimeError("JWT_SECRET must be set to a strong secret in production.")


@lru_cache
def get_settings() -> Settings:
    settings = Settings()
    settings.validate_production_secrets()
    return settings
