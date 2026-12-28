from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import AuthContext, require_superadmin
from app.core.database import get_db
from app.core.errors import AppError
from app.core.security import hash_password
from app.core.tenant_schema import provision_tenant_schema, slug_to_schema_name
from app.models.tenant import Tenant, TenantMembership, User
from app.schemas.auth import EMAIL_PATTERN

router = APIRouter(prefix="/tenants", tags=["tenants"])


class CreateTenantRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    slug: str = Field(min_length=2, max_length=60, pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=2, max_length=160)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    owner_full_name: str = Field(min_length=2, max_length=160)
    owner_email: str = Field(min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    owner_password: str = Field(min_length=8, max_length=128)
    owner_phone: str | None = Field(default=None, max_length=32)


@router.get("")
async def list_tenants(
    _ctx: AuthContext = Depends(require_superadmin),
    session: AsyncSession = Depends(get_db),
) -> list[dict]:
    res = await session.execute(select(Tenant).order_by(Tenant.created_at.desc()))
    return [
        {
            "id": t.id,
            "slug": t.slug,
            "schema_name": t.schema_name or slug_to_schema_name(t.slug),
            "name": t.name,
            "timezone": t.timezone,
            "is_active": t.is_active,
        }
        for t in res.scalars().all()
    ]


@router.post("", status_code=201)
async def create_tenant_with_schema(
    payload: CreateTenantRequest,
    _ctx: AuthContext = Depends(require_superadmin),
    session: AsyncSession = Depends(get_db),
) -> dict:
    existing = await session.execute(select(Tenant).where(Tenant.slug == payload.slug))
    if existing.scalar_one_or_none() is not None:
        raise AppError("TENANT_EXISTS", f"Tenant slug '{payload.slug}' already exists.", status_code=409)

    schema_name = slug_to_schema_name(payload.slug)
    tenant = Tenant(
        slug=payload.slug,
        schema_name=schema_name,
        name=payload.name,
        timezone=payload.timezone,
        is_active=True,
    )
    session.add(tenant)
    await session.flush()

    # Create or reuse ground owner user in public.users
    user_res = await session.execute(select(User).where(User.email == payload.owner_email.lower()))
    owner = user_res.scalar_one_or_none()
    if owner is None:
        owner = User(
            email=payload.owner_email.lower(),
            full_name=payload.owner_full_name,
            phone=payload.owner_phone,
            password_hash=hash_password(payload.owner_password),
        )
        session.add(owner)
        await session.flush()

    session.add(TenantMembership(tenant_id=tenant.id, user_id=owner.id, role="tenant_owner"))

    # Provision the ground owner's isolated PostgreSQL schema + all tenant tables + default surfaces
    await provision_tenant_schema(session, schema_name, tenant_id=tenant.id)
    await session.commit()

    return {
        "id": tenant.id,
        "slug": tenant.slug,
        "schema_name": tenant.schema_name,
        "name": tenant.name,
        "owner_email": owner.email,
    }


class UpdateTenantRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=2, max_length=160)
    timezone: str = Field(default="Asia/Kolkata", max_length=64)
    is_active: bool = True


@router.put("/{tenant_id}")
async def update_tenant(
    tenant_id: str,
    payload: UpdateTenantRequest,
    _ctx: AuthContext = Depends(require_superadmin),
    session: AsyncSession = Depends(get_db),
) -> dict:
    res = await session.execute(select(Tenant).where(Tenant.id == tenant_id))
    tenant = res.scalar_one_or_none()
    if tenant is None:
        raise AppError("TENANT_NOT_FOUND", "Tenant not found.", status_code=404)
    tenant.name = payload.name.strip()
    tenant.timezone = payload.timezone.strip()
    tenant.is_active = payload.is_active
    await session.flush()
    await session.refresh(tenant)
    out = {
        "id": tenant.id,
        "slug": tenant.slug,
        "schema_name": tenant.schema_name or slug_to_schema_name(tenant.slug),
        "name": tenant.name,
        "timezone": tenant.timezone,
        "is_active": tenant.is_active,
    }
    await session.commit()
    return out
