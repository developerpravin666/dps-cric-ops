from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db, set_tenant_context
from app.core.errors import AppError
from app.core.security import create_access_token, hash_password, verify_password
from app.core.tenant_schema import slug_to_schema_name
from app.models.tenant import Tenant, TenantMembership, User
from app.schemas.auth import EMAIL_PATTERN, LoginRequest, RegisterRequest, TokenResponse

router = APIRouter(prefix="/auth", tags=["auth"])


class SuperadminLoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=5, max_length=255, pattern=EMAIL_PATTERN)
    password: str = Field(min_length=6, max_length=128)


@router.post("/superadmin/login", response_model=TokenResponse)
async def superadmin_login(
    payload: SuperadminLoginRequest,
    session: AsyncSession = Depends(get_db),
) -> TokenResponse:
    user_res = await session.execute(select(User).where(User.email == payload.email.lower().strip()))
    user = user_res.scalar_one_or_none()
    if user is None or not user.is_superadmin or not verify_password(payload.password, user.password_hash):
        raise AppError("AUTH_INVALID_CREDENTIALS", "Invalid superadmin credentials.", status_code=401)

    token = create_access_token(
        user.id,
        tenant_id="platform",
        role="platform_admin",
        extra={"is_superadmin": True},
    )
    return TokenResponse(
        access_token=token,
        tenant_id="platform",
        tenant_slug="platform",
        user_id=user.id,
        role="platform_admin",
        full_name=user.full_name,
    )


@router.post("/register", response_model=TokenResponse, status_code=201)
async def register(payload: RegisterRequest, session: AsyncSession = Depends(get_db)) -> TokenResponse:
    tenant_res = await session.execute(select(Tenant).where(Tenant.slug == payload.tenant_slug))
    tenant = tenant_res.scalar_one_or_none()
    if tenant is None:
        raise AppError("TENANT_NOT_FOUND", "Club tenant not found.", status_code=404)

    schema_name = tenant.schema_name or slug_to_schema_name(tenant.slug)
    await set_tenant_context(session, tenant.id, schema_name=schema_name)

    email = payload.email.lower().strip()
    user_res = await session.execute(select(User).where(User.email == email))
    if user_res.scalar_one_or_none() is not None:
        raise AppError("AUTH_EMAIL_EXISTS", "Email is already registered.", status_code=409)

    user = User(
        email=email,
        full_name=payload.full_name,
        phone=payload.phone,
        password_hash=hash_password(payload.password),
    )
    session.add(user)
    await session.flush()

    membership = TenantMembership(tenant_id=tenant.id, user_id=user.id, role="player")
    session.add(membership)
    await session.commit()

    token = create_access_token(
        user.id,
        tenant.id,
        membership.role,
        extra={"schema_name": schema_name},
    )
    return TokenResponse(
        access_token=token,
        tenant_id=tenant.id,
        tenant_slug=tenant.slug,
        user_id=user.id,
        role=membership.role,
        full_name=user.full_name,
    )


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, session: AsyncSession = Depends(get_db)) -> TokenResponse:
    """Unified auto-detected login: determines Superadmin vs Ground Owner/Scorer/Player automatically."""
    email = payload.email.lower().strip()
    user_res = await session.execute(select(User).where(User.email == email))
    user = user_res.scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError("AUTH_INVALID_CREDENTIALS", "Invalid email or password.", status_code=401)

    # 1. Auto-detect Platform Superadmin
    if user.is_superadmin:
        if payload.tenant_slug:
            t_res = await session.execute(select(Tenant).where(Tenant.slug == payload.tenant_slug))
            tenant = t_res.scalar_one_or_none()
            if tenant is not None:
                schema_name = tenant.schema_name or slug_to_schema_name(tenant.slug)
                token = create_access_token(
                    user.id,
                    tenant.id,
                    "platform_admin",
                    extra={"schema_name": schema_name, "is_superadmin": True},
                )
                return TokenResponse(
                    access_token=token,
                    tenant_id=tenant.id,
                    tenant_slug=tenant.slug,
                    user_id=user.id,
                    role="platform_admin",
                    full_name=user.full_name,
                )

        token = create_access_token(
            user.id,
            tenant_id="platform",
            role="platform_admin",
            extra={"is_superadmin": True},
        )
        return TokenResponse(
            access_token=token,
            tenant_id="platform",
            tenant_slug="platform",
            user_id=user.id,
            role="platform_admin",
            full_name=user.full_name,
        )

    # 2. Auto-detect Tenant Membership (ground owner / admin / scorer / player)
    if payload.tenant_slug:
        t_res = await session.execute(select(Tenant).where(Tenant.slug == payload.tenant_slug))
        tenant = t_res.scalar_one_or_none()
        if tenant is None:
            raise AppError("TENANT_NOT_FOUND", "Club tenant not found.", status_code=404)
        mem_res = await session.execute(
            select(TenantMembership).where(
                and_(TenantMembership.tenant_id == tenant.id, TenantMembership.user_id == user.id)
            )
        )
        membership = mem_res.scalar_one_or_none()
    else:
        row_res = await session.execute(
            select(TenantMembership, Tenant)
            .join(Tenant, TenantMembership.tenant_id == Tenant.id)
            .where(and_(TenantMembership.user_id == user.id, Tenant.is_active.is_(True)))
            .order_by(TenantMembership.created_at.asc())
            .limit(1)
        )
        pair = row_res.first()
        if pair is None:
            raise AppError("AUTH_FORBIDDEN", "User does not belong to any active club tenant.", status_code=403)
        membership, tenant = pair

    if membership is None:
        raise AppError("AUTH_FORBIDDEN", "User does not belong to this tenant.", status_code=403)

    schema_name = tenant.schema_name or slug_to_schema_name(tenant.slug)
    await set_tenant_context(session, tenant.id, schema_name=schema_name)

    token = create_access_token(
        user.id,
        tenant.id,
        membership.role,
        extra={"schema_name": schema_name},
    )
    return TokenResponse(
        access_token=token,
        tenant_id=tenant.id,
        tenant_slug=tenant.slug,
        user_id=user.id,
        role=membership.role,
        full_name=user.full_name,
    )
