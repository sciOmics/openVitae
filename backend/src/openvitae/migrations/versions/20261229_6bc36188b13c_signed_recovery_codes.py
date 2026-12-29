"""signed recovery codes

Recovery codes were stored as a plain SHA-256, which a leaked database would let someone guess
(they're short). They're now that hash signed with the server key; existing ones are signed here.

Revision ID: 6bc36188b13c
Revises: 4ca1010f4e33
Create Date: 2026-12-29 14:00:21.993745

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import context, op

from openvitae.config import get_settings
from openvitae.crypto import sign

# revision identifiers, used by Alembic.
revision: str = "6bc36188b13c"
down_revision: str | Sequence[str] | None = "4ca1010f4e33"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


# As openvitae.services.accounts.RECOVERY_CODE_PURPOSE, written out so this stays as it is.
PURPOSE = "recovery-code"


def upgrade() -> None:
    settings = context.config.attributes.get("settings") or get_settings()
    connection = op.get_bind()
    rows = connection.execute(sa.text("SELECT id, code_hash FROM recovery_codes")).all()
    for row_id, digest in rows:
        connection.execute(
            sa.text("UPDATE recovery_codes SET code_hash = :signed WHERE id = :id"),
            {"signed": sign(settings.secrets_dir, PURPOSE, digest), "id": row_id},
        )


def downgrade() -> None:
    # The signature can't be undone: an older version would refuse the codes. Turning two-factor
    # sign-in off and on again issues new ones.
    pass
