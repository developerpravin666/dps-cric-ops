from __future__ import annotations

import hashlib
import hmac
from pathlib import Path

import pytest

from app.core.security import verify_whatsapp_signature
from app.models.tenant import Tenant
from app.services.whatsapp_service import process_whatsapp_webhook


def test_migration_enables_rls_and_double_booking_constraints() -> None:
    mig = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "0001_initial_schema_and_rls.py"
    content = mig.read_text(encoding="utf-8")
    assert "ENABLE ROW LEVEL SECURITY" in content
    assert "FORCE ROW LEVEL SECURITY" in content
    assert "ex_slots_no_overlap" in content
    assert "uq_active_booking_per_slot" in content


def test_whatsapp_signature_verification() -> None:
    secret = "super-secret-app-key"
    body = b'{"object":"whatsapp_business_account"}'
    good_sig = "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    assert verify_whatsapp_signature(body, good_sig, secret) is True
    assert verify_whatsapp_signature(body, "sha256=badsignature", secret) is False
    assert verify_whatsapp_signature(body, None, secret) is False


@pytest.mark.asyncio
async def test_whatsapp_webhook_wamid_deduplication(db_session) -> None:
    tenant = Tenant(slug="wa-club", name="WA Club")
    db_session.add(tenant)
    await db_session.commit()

    payload = {
        "entry": [
            {
                "changes": [
                    {
                        "value": {
                            "statuses": [
                                {"id": "wamid.HBgMOTE5ODc2NTQzMjEw", "status": "delivered", "recipient_id": "919876543210"}
                            ]
                        }
                    }
                ]
            }
        ]
    }
    p1, d1 = await process_whatsapp_webhook(db_session, tenant.id, payload)
    assert (p1, d1) == (1, 0)

    p2, d2 = await process_whatsapp_webhook(db_session, tenant.id, payload)
    assert (p2, d2) == (0, 1)
