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
    if not user_id or not tenant_id:
        raise AppError("AUTH_INVALID_CREDENTIALS", "Malformed token claims.", status_code=401)

    await set_tenant_context(session, tenant_id)
    return AuthContext(user_id=user_id, tenant_id=tenant_id, role=role)


def require_roles(*allowed_roles: str) -> Callable:
    async def _checker(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
        if ctx.role not in allowed_roles and ctx.role != "platform_admin":
            raise AppError("AUTH_FORBIDDEN", "Insufficient role for this action.", status_code=403)
        return ctx

    return _checker


async def resolve_public_tenant(
    tenant_slug: str,
    session: AsyncSession = Depends(get_db),
) -> Tenant:
    res = await session.execute(select(Tenant).where(Tenant.slug == tenant_slug, Tenant.is_active.is_(True)))
    tenant = res.scalar_one_or_none()
    if tenant is None:
        raise AppError("TENANT_NOT_FOUND", "Tenant not found.", status_code=404)
    await set_tenant_context(session, tenant.id)
    return tenant
