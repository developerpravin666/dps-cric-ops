from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db, set_tenant_context
from app.core.errors import AppError
from app.core.security import create_access_token, hash_password, verify_password
from app.models.tenant import Tenant, TenantMembership, User
from app.schemas.auth import LoginRequest, RegisterRequest, TokenResponse

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=201)
async def register(payload: RegisterRequest, session: AsyncSession = Depends(get_db)) -> TokenResponse:
    tenant_res = await session.execute(select(Tenant).where(Tenant.slug == payload.tenant_slug))
    tenant = tenant_res.scalar_one_or_none()
    if tenant is None:
        raise AppError("TENANT_NOT_FOUND", "Club tenant not found.", status_code=404)

    await set_tenant_context(session, tenant.id)

    user_res = await session.execute(select(User).where(User.email == payload.email.lower()))
    user = user_res.scalar_one_or_none()
    if user is not None:
        raise AppError("AUTH_EMAIL_EXISTS", "Email is already registered.", status_code=409)

    user = User(
        email=payload.email.lower(),
        full_name=payload.full_name,
        phone=payload.phone,
        password_hash=hash_password(payload.password),
    )
    session.add(user)
    await session.flush()

    membership = TenantMembership(tenant_id=tenant.id, user_id=user.id, role="player")
    session.add(membership)
    await session.commit()

    token = create_access_token(user.id, tenant.id, membership.role)
    return TokenResponse(
        access_token=token,
        tenant_id=tenant.id,
        user_id=user.id,
        role=membership.role,
        full_name=user.full_name,
    )


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, session: AsyncSession = Depends(get_db)) -> TokenResponse:
    tenant_res = await session.execute(select(Tenant).where(Tenant.slug == payload.tenant_slug))
    tenant = tenant_res.scalar_one_or_none()
    if tenant is None:
        raise AppError("TENANT_NOT_FOUND", "Club tenant not found.", status_code=404)

    await set_tenant_context(session, tenant.id)

    user_res = await session.execute(select(User).where(User.email == payload.email.lower()))
    user = user_res.scalar_one_or_none()
    if user is None or not verify_password(payload.password, user.password_hash):
        raise AppError("AUTH_INVALID_CREDENTIALS", "Invalid email or password.", status_code=401)

    mem_res = await session.execute(
        select(TenantMembership).where(
            and_(TenantMembership.tenant_id == tenant.id, TenantMembership.user_id == user.id)
        )
    )
    membership = mem_res.scalar_one_or_none()
    if membership is None:
        raise AppError("AUTH_FORBIDDEN", "User does not belong to this tenant.", status_code=403)

    token = create_access_token(user.id, tenant.id, membership.role)
    return TokenResponse(
        access_token=token,
        tenant_id=tenant.id,
        user_id=user.id,
        role=membership.role,
        full_name=user.full_name,
    )
