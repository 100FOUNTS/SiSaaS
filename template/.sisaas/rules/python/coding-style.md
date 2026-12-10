# Python Coding Style — SiSaaS

Applies to: `.py` files in FastAPI backends, Odoo modules, scripts, and automation.

---

## Types

- Type hints on every function signature — parameters and return type
- Use `X | None` (Python 3.10+) not `Optional[X]`
- Use `X | Y` not `Union[X, Y]`
- Never use `Any` — use `object`, `dict[str, Any]` only when truly unknown, or a proper model
- Prefer `TypeAlias` for complex repeated types

```python
# ✅
def get_user(user_id: int) -> User | None: ...
def process(items: list[str]) -> dict[str, int]: ...

# ❌
def get_user(user_id: int) -> Optional[User]: ...
def process(items: List[str]) -> Dict[str, int]: ...
```

---

## Pydantic models (FastAPI)

- All request bodies and response models use Pydantic `BaseModel`
- Use `model_validator` for cross-field validation
- Use `Field(...)` for required fields, `Field(default=...)` for optional
- Never expose internal DB fields in response models — use separate schemas

```python
# ✅
class UserCreate(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=8)
    name: str = Field(..., max_length=100)

class UserResponse(BaseModel):
    id: int
    email: str
    name: str
    model_config = ConfigDict(from_attributes=True)

# ❌
class User(BaseModel):
    id: int
    email: str
    password_hash: str  # Never expose in response
```

---

## FastAPI patterns

- Use dependency injection for auth, DB sessions, config
- Never put business logic in route handlers — use service functions
- Route handler = validate input + call service + return response

```python
# ✅
@router.get("/users/{user_id}", response_model=UserResponse)
async def get_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    user = await user_service.get_by_id(db, user_id)
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    return user

# ❌ — business logic in handler
@router.get("/users/{user_id}")
async def get_user(user_id: int, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.id == user_id))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    # ... more logic here
```

---

## Error handling

- Raise `HTTPException` at the router level
- Use custom exception classes for domain errors, catch at middleware
- Never return error details that expose internals to the client

```python
# ✅
class UserNotFoundError(Exception):
    def __init__(self, user_id: int):
        self.user_id = user_id

# In service
async def get_by_id(db: AsyncSession, user_id: int) -> User:
    user = await db.get(User, user_id)
    if not user:
        raise UserNotFoundError(user_id)
    return user

# In router — translate domain error to HTTP
@router.get("/users/{user_id}")
async def get_user(user_id: int, db: AsyncSession = Depends(get_db)):
    try:
        return await user_service.get_by_id(db, user_id)
    except UserNotFoundError:
        raise HTTPException(status_code=404, detail="User not found")
```

---

## Async

- All DB operations are async — use `async`/`await` consistently
- Never mix sync and async in the same call chain without `run_in_executor`
- Use `asyncio.gather()` for parallel independent operations

```python
# ✅ — parallel fetches
user, settings = await asyncio.gather(
    user_service.get_by_id(db, user_id),
    settings_service.get_by_user(db, user_id),
)

# ❌ — sequential when independent
user = await user_service.get_by_id(db, user_id)
settings = await settings_service.get_by_user(db, user_id)
```

---

## Common mistakes

- ❌ Mutable default arguments: `def f(items: list = [])` — use `None` and set inside
- ❌ `print()` in production code — use `logging` or `structlog`
- ❌ Bare `except:` — always catch specific exceptions
- ❌ `time.sleep()` in async code — use `asyncio.sleep()`
