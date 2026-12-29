"""Store the Master-configured tanker rate matrix."""

from alembic import op
import sqlalchemy as sa

revision = "2d6b918fe4a0"
down_revision = "704be78d23a6"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "tanker_rate_matrix",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("bands", sa.JSON(), nullable=False),
    )
    if op.get_context().dialect.name != "sqlite":
        op.alter_column("tanker_reports", "ul_point", existing_type=sa.String(150), type_=sa.String(311), existing_nullable=False)


def downgrade():
    if op.get_context().dialect.name != "sqlite":
        op.alter_column("tanker_reports", "ul_point", existing_type=sa.String(311), type_=sa.String(150), existing_nullable=False)
    op.drop_table("tanker_rate_matrix")
