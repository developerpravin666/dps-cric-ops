from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from fastapi import Depends, Header
from jwt import InvalidTokenError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db, set_tenant_context
from app.core.errors import AppError
from app.core.security import decode_access_token
from app.models.tenant import Tenant


@dataclass
class AuthContext:
    user_id: str
    tenant_id: str
    role: str
    schema_name: str | None = None
    is_superadmin: bool = False


async def get_auth_context(
    authorization: str | None = Header(default=None),
    session: AsyncSession = Depends(get_db),
) -> AuthContext:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AppError("AUTH_INVALID_CREDENTIALS", "Missing Bearer access token.", status_code=401)
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = decode_access_token(token)
    except InvalidTokenError as exc:
        raise AppError("AUTH_INVALID_CREDENTIALS", "Invalid or expired token.", status_code=401) from exc

    user_id = str(payload.get("sub", ""))
    tenant_id = str(payload.get("tenant_id", ""))
    role = str(payload.get("role", "spectator"))
    schema_name = payload.get("schema_name")
    is_superadmin = bool(payload.get("is_superadmin", False))

    if not user_id:
        raise AppError("AUTH_INVALID_CREDENTIALS", "Malformed token claims.", status_code=401)

    if tenant_id and tenant_id != "platform":
        await set_tenant_context(session, tenant_id, schema_name=schema_name)

    return AuthContext(
        user_id=user_id,
        tenant_id=tenant_id,
        role=role,
        schema_name=schema_name,
        is_superadmin=is_superadmin,
    )


def require_roles(*allowed_roles: str) -> Callable:
    async def _checker(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if ctx.is_superadmin or ctx.role == "platform_admin":
            return ctx
        if ctx.role not in allowed_roles:
            raise AppError("AUTH_FORBIDDEN", "Insufficient role for this action.", status_code=403)
        return ctx

    return _checker


def require_superadmin(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
    if not (ctx.is_superadmin or ctx.role == "platform_admin"):
        raise AppError("AUTH_FORBIDDEN", "Platform superadmin access required.", status_code=403)
    return ctx


async def resolve_public_tenant(
    tenant_slug: str,
    session: AsyncSession = Depends(get_db),
) -> Tenant:
    res = await session.execute(select(Tenant).where(Tenant.slug == tenant_slug, Tenant.is_active.is_(True)))
    tenant = res.scalar_one_or_none()
    if tenant is None:
        raise AppError("TENANT_NOT_FOUND", "Tenant not found.", status_code=404)
    await set_tenant_context(session, tenant.id, schema_name=tenant.schema_name)
    return tenant
