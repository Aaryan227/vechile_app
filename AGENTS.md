# Repository Guidelines

## Project Structure

`app/main.py` is the FastAPI entry point and serves the browser UI from `static/`. Put HTTP endpoints in `app/routers/`, business logic in `app/services/`, and Pydantic request and response models in `app/schemas/`. SQLAlchemy models live in `app/db/models/`, with schema migrations in `alembic/versions/`. Shared settings, authentication, dependencies, and response envelopes live in `app/core/`. API tests are grouped by feature in `tests/`.

## Local Development

Use Python 3.11 to match the Render configuration. Run these commands from the repository root in an activated virtual environment.

- `python -m pip install -r requirements.txt` installs application and test dependencies.
- `Copy-Item .env.example .env` creates a local settings file in PowerShell. Set `DATABASE_URL` to a development database and keep credentials and Firebase keys out of Git.
- `alembic upgrade head` applies pending migrations to the configured database.
- `python -m uvicorn app.main:app --reload` starts the development server. Swagger UI is available at `http://127.0.0.1:8000/docs`.

## Coding Style

Follow the surrounding Python code with four-space indentation, `snake_case` for modules and functions, and `PascalCase` for classes. Name feature services after their domain, such as `vehicle_service.py`. Reuse the shared response envelope when adding API endpoints. Include an Alembic revision when changing the database schema.

## Testing

Run the full suite with `python -m pytest` or target a feature with `python -m pytest tests/test_vehicles.py`. Name files `test_<feature>.py` and test functions `test_<behavior>`. Reuse the FastAPI client, SQLite database, and authentication fixtures in `tests/conftest.py`. For endpoint changes, cover the success path and relevant validation or authorization failures.

## Commits and Pull Requests

Follow recent commit subjects such as `feat: add in-app notifications` or `fix(alembic): reference the correct table`. In pull requests, describe the change, summarize test results, and highlight any migration or configuration changes. Link the issue when one exists and include screenshots for visible changes to the browser UI.
