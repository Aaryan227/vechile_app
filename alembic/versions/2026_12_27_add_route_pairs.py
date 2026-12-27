"""Store RTKM for loading and unloading pairs."""

from alembic import op
import sqlalchemy as sa

revision = "d7a02a72f431"
down_revision = "c71d356b1f40"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "route_pairs",
        sa.Column("loading_id", sa.Integer(), sa.ForeignKey("route_points.id"), primary_key=True),
        sa.Column("unloading_id", sa.Integer(), sa.ForeignKey("route_points.id"), primary_key=True),
        sa.Column("rtkm", sa.Float(), nullable=False),
    )


def downgrade():
    op.drop_table("route_pairs")
