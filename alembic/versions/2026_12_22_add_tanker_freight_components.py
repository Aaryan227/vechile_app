"""Store vehicle volume and tanker freight components."""

from alembic import op
import sqlalchemy as sa

revision = "ea38932fd602"
down_revision = "b4c8109d3e51"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("vehicles", sa.Column("volume_kl", sa.Float(), nullable=True))
    for name in ("volume_kl", "rate_per_kl", "bfdz", "fdz"):
        op.add_column("tanker_reports", sa.Column(name, sa.Float(), nullable=True))


def downgrade():
    for name in ("fdz", "bfdz", "rate_per_kl", "volume_kl"):
        op.drop_column("tanker_reports", name)
    op.drop_column("vehicles", "volume_kl")
