# Go Testing — SiSaaS

Applies to: `*_test.go` files.

---

## Structure

- Table-driven tests for functions with multiple input/output combinations
- Test file in the same package as the code being tested (white-box) or `_test` suffix package (black-box)
- Test name: `TestFunctionName_Condition_ExpectedResult`

```go
// ✅ Table-driven
func TestGetUser(t *testing.T) {
    tests := []struct {
        name    string
        userID  int64
        want    *User
        wantErr bool
    }{
        {
            name:   "returns user when exists",
            userID: 1,
            want:   &User{ID: 1, Email: "a@b.com"},
        },
        {
            name:    "returns error when not found",
            userID:  99999,
            wantErr: true,
        },
    }

    for _, tt := range tests {
        t.Run(tt.name, func(t *testing.T) {
            got, err := store.GetUser(context.Background(), tt.userID)
            if (err != nil) != tt.wantErr {
                t.Errorf("GetUser() error = %v, wantErr %v", err, tt.wantErr)
                return
            }
            if !reflect.DeepEqual(got, tt.want) {
                t.Errorf("GetUser() = %v, want %v", got, tt.want)
            }
        })
    }
}
```

---

## Mocks

Use interfaces to mock dependencies — no mocking frameworks needed for simple cases.

```go
// Mock implementation for testing
type mockUserStore struct {
    users map[int64]*User
}

func (m *mockUserStore) GetUser(_ context.Context, id int64) (*User, error) {
    u, ok := m.users[id]
    if !ok {
        return nil, ErrNotFound
    }
    return u, nil
}

// In test
func TestUserService_GetUser(t *testing.T) {
    store := &mockUserStore{
        users: map[int64]*User{1: {ID: 1, Email: "a@b.com"}},
    }
    svc := NewUserService(store, slog.Default())
    // ...
}
```

---

## HTTP handler tests

Use `net/http/httptest` — no external test server needed.

```go
func TestGetUserHandler(t *testing.T) {
    req := httptest.NewRequest(http.MethodGet, "/users/1", nil)
    w   := httptest.NewRecorder()

    handler.ServeHTTP(w, req)

    res := w.Result()
    if res.StatusCode != http.StatusOK {
        t.Errorf("status = %d, want 200", res.StatusCode)
    }
}
```

---

## Coverage and conventions

- Run: `go test ./... -cover`
- Target: 80% minimum, 100% on auth and billing paths
- Use `t.Helper()` in helper functions so failures point to the caller
- Use `t.Cleanup()` instead of `defer` for test teardown
