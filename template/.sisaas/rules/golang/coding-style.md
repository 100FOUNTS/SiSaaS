# Go Coding Style — SiSaaS

Applies to: `.go` files in Go API backends and services.

---

## Error handling

- Always handle errors — never use `_` to discard an error silently
- Wrap errors with context: `fmt.Errorf("getting user %d: %w", id, err)`
- Return errors up the call stack — don't log AND return
- Use `errors.Is()` and `errors.As()` to check error types

```go
// ✅
func GetUser(ctx context.Context, id int64) (*User, error) {
    user, err := db.QueryUser(ctx, id)
    if err != nil {
        return nil, fmt.Errorf("getting user %d: %w", id, err)
    }
    return user, nil
}

// ❌ — discarded error
user, _ := db.QueryUser(ctx, id)

// ❌ — log AND return (logs the same error twice up the stack)
if err != nil {
    log.Printf("error: %v", err)
    return nil, err
}
```

---

## Interfaces

- Accept interfaces, return structs
- Keep interfaces small — one or two methods
- Define interfaces where they are used, not where they are implemented

```go
// ✅ — small interface defined at the consumer
type UserStore interface {
    GetUser(ctx context.Context, id int64) (*User, error)
    CreateUser(ctx context.Context, u CreateUserInput) (*User, error)
}

type UserService struct {
    store UserStore  // depends on interface, not concrete type
}

// ❌ — large interface, defined at implementation
type BigStore interface {
    GetUser(...)
    CreateUser(...)
    UpdateUser(...)
    DeleteUser(...)
    ListUsers(...)
    // 20 more methods...
}
```

---

## Context

- Every function that does I/O accepts `context.Context` as the first parameter
- Never store context in a struct — pass it explicitly
- Respect context cancellation in loops and DB queries

```go
// ✅
func (s *UserService) GetUser(ctx context.Context, id int64) (*User, error) {
    return s.store.GetUser(ctx, id)
}

// ❌
type Service struct {
    ctx context.Context  // never store context
}
```

---

## Naming

- Exported names: `PascalCase` — `UserService`, `GetUser`
- Unexported names: `camelCase` — `userStore`, `getUser`
- Acronyms: `UserID` not `UserId`, `HTTPClient` not `HttpClient`
- Avoid stutter: `user.UserID` → `user.ID`

---

## Structs and constructors

- Use constructor functions for structs with validation or dependencies
- Use functional options pattern for optional config

```go
// ✅
type UserService struct {
    store  UserStore
    logger *slog.Logger
}

func NewUserService(store UserStore, logger *slog.Logger) *UserService {
    return &UserService{store: store, logger: logger}
}

// ❌ — exported fields invite direct mutation
type UserService struct {
    Store  UserStore
    Logger *slog.Logger
}
```

---

## Common mistakes

- ❌ Global variables for dependencies — inject them via constructors
- ❌ `panic()` in library code — only in `main()` for unrecoverable startup errors
- ❌ Goroutine leaks — always ensure goroutines can exit via context or channel
- ❌ Copying `sync.Mutex` — always use pointer receivers on types with mutexes
