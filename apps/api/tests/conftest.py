import asyncio
import os
import tempfile

# Test environment must be pinned before importing the app/config
_tmp_db = os.path.join(tempfile.mkdtemp(prefix="gravel-test-"), "test.db")
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_tmp_db}"
os.environ["LOCAL_TOKEN"] = "test-local-token"
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="gravel-test-data-")
os.environ["BUILTIN_RUNNER"] = "false"
os.environ["ENCRYPTION_KEY"] = "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY="
os.environ["CODE_GRAPH_AUTO_BUILD"] = "false"  # never reach GitHub from tests
os.environ["UPLOAD_DIR"] = tempfile.mkdtemp(prefix="gravel-test-uploads-")
os.environ["PROJECTS_DIR"] = tempfile.mkdtemp(prefix="gravel-test-projects-")  # never ~/Gravel from tests

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient

from db.base import Base
from db.session import engine
from main import app  # noqa: E402  (env must be set first)


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest_asyncio.fixture(autouse=True)
async def _fresh_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield


@pytest_asyncio.fixture
async def client():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as c:
        yield c


@pytest_asyncio.fixture
async def auth_headers(client: AsyncClient):
    """The desktop app's local token: every call with it acts as the one local user."""
    return {"Authorization": "Bearer test-local-token"}


@pytest_asyncio.fixture
async def project(client: AsyncClient, auth_headers: dict):
    resp = await client.post("/api/projects", json={"name": "Test Project"}, headers=auth_headers)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def start_runner(client: AsyncClient, headers: dict, name: str = "This computer",
                       executor: str = "claude-code") -> tuple[dict, dict]:
    """Register a runner the way `gravel work` does. Returns (registration, the runner's auth headers)."""
    resp = await client.post("/api/runners/register", json={"host_label": name, "executor": executor}, headers=headers)
    assert resp.status_code == 201, resp.text
    registration = resp.json()
    return registration, {"Authorization": f"Bearer {registration['runtime_token']}"}
