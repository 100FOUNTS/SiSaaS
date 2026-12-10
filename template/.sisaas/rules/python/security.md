# Python Security — SiSaaS

Applies to all Python backend code. See also: `rules/common/security.md`.

---

## Secrets and environment

- NEVER hardcode secrets — API keys, passwords, tokens, connection strings
- Use `pydantic-settings` to validate all env vars at startup

```python
# ✅
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    database_url: str
    secret_key: str
    stripe_secret_key: str

    model_config = SettingsConfig(env_file=".env")

settings = Settings()  # Fails fast if any var is missing
```

---

## SQL — never raw queries with f-strings

```python
# ✅ — SQLAlchemy ORM or parameterized
result = await db.execute(
    select(User).where(User.email == email)
)

# ✅ — Raw SQL with params (never f-strings)
result = await db.execute(
    text("SELECT * FROM users WHERE email = :email"),
    {"email": email}
)

# ❌ — SQL injection
result = await db.execute(f"SELECT * FROM users WHERE email = '{email}'")
```

---

## Authentication

- Use `python-jose` or `PyJWT` for JWT — never implement your own
- Always verify token signature AND expiry
- Use `secrets.token_urlsafe()` for generating random tokens — not `random`

```python
# ✅
from jose import JWTError, jwt
import secrets

def verify_token(token: str) -> dict:
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=["HS256"])
        return payload
    except JWTError:
        raise HTTPException(status_code=401, detail="Invalid token")

def generate_reset_token() -> str:
    return secrets.token_urlsafe(32)  # ✅

# ❌
import random
token = str(random.randint(100000, 999999))  # Not cryptographically secure
```

---

## Password hashing

```python
# ✅ — use passlib with bcrypt
from passlib.context import CryptContext
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

def hash_password(password: str) -> str:
    return pwd_context.hash(password)

def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)

# ❌
import hashlib
hashed = hashlib.md5(password.encode()).hexdigest()  # Never MD5 for passwords
```

---

## Input validation

- All user input goes through Pydantic before touching business logic
- Validate file uploads: type, size, filename (no path traversal)
- Rate limit all public endpoints — use `slowapi` or middleware

```python
from slowapi import Limiter
from slowapi.util import get_remote_address

limiter = Limiter(key_func=get_remote_address)

@router.post("/auth/login")
@limiter.limit("5/minute")
async def login(request: Request, credentials: LoginRequest): ...
```

---

## Incident response

When a vulnerability is found:
1. Stop the affected service immediately if critical
2. Rotate any exposed secrets
3. Fix the issue and add a regression test
4. Review similar patterns in the rest of the codebase
