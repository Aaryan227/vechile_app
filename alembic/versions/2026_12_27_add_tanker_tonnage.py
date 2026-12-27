"""Store tonnage for tanker reports priced by ton."""

from alembic import op
import sqlalchemy as sa

revision = "c71d356b1f40"
down_revision = "ea38932fd602"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("tanker_reports", sa.Column("tonnage", sa.Float(), nullable=True))


def downgrade():
    op.drop_column("tanker_reports", "tonnage")
