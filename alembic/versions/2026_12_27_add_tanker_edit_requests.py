"""Store tanker report edit requests and review decisions."""

from alembic import op
import sqlalchemy as sa

revision = "704be78d23a6"
down_revision = "d7a02a72f431"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "tanker_report_edit_requests",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("report_id", sa.Integer(), sa.ForeignKey("tanker_reports.id", ondelete="CASCADE"), nullable=False),
        sa.Column("requested_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("reviewed_by", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL")),
        sa.Column("changes", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(), nullable=False),
        sa.Column("reviewed_at", sa.DateTime()),
        sa.Column("report_updated_at", sa.DateTime(), nullable=False),
    )
    op.create_index("ix_tanker_report_edit_requests_report_id", "tanker_report_edit_requests", ["report_id"])


def downgrade():
    op.drop_table("tanker_report_edit_requests")
