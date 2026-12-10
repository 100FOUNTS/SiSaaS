# Python Testing — SiSaaS

Applies to: `test_*.py` and `*_test.py` files.

---

## Framework and structure

- Use `pytest` — not `unittest`
- Test files mirror source files: `src/services/user.py` → `tests/services/test_user.py`
- Test names: `test_should_[expected]_when_[condition]`
- Group with classes only when sharing fixtures — otherwise flat functions

```python
# ✅
async def test_should_return_none_when_user_not_found(db: AsyncSession):
    result = await user_service.get_by_id(db, user_id=99999)
    assert result is None

# ❌
def test_user():  # vague
    ...
```

---

## Async tests

```python
import pytest

@pytest.mark.asyncio
async def test_create_user(db: AsyncSession):
    user = await user_service.create(db, email="test@example.com", name="Test")
    assert user.id is not None
    assert user.email == "test@example.com"
```

Configure once in `pyproject.toml`:
```toml
[tool.pytest.ini_options]
asyncio_mode = "auto"
```

---

## Fixtures

- Use `conftest.py` for shared fixtures
- DB fixture: create a transaction, yield the session, rollback after test
- Never use production DB — use a test DB or SQLite for unit tests

```python
# conftest.py
@pytest.fixture
async def db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    async with AsyncSession(engine) as session:
        yield session
        await session.rollback()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)

@pytest.fixture
def client(db: AsyncSession):
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as c:
        yield c
    app.dependency_overrides.clear()
```

---

## What to test

- Every service function has at least one happy path and one error path
- Every API endpoint has an integration test (using `TestClient` or `httpx.AsyncClient`)
- Every Pydantic validator has a test for valid and invalid input

```python
# ✅ Happy path + error path
async def test_get_user_returns_user_when_exists(db):
    created = await user_service.create(db, email="a@b.com", name="A")
    result = await user_service.get_by_id(db, created.id)
    assert result is not None
    assert result.email == "a@b.com"

async def test_get_user_returns_none_when_not_found(db):
    result = await user_service.get_by_id(db, user_id=99999)
    assert result is None
```

---

## Coverage

- Minimum 80% coverage — run with `pytest --cov=src --cov-report=term-missing`
- 100% coverage on security-critical paths (auth, payments, permissions)
