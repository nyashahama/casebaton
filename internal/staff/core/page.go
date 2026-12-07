package core

import (
	"encoding/base64"
	"encoding/json"
	"net/http"
	"strconv"
	"time"
)

// ReadPage reads the limit and cursor of a queue request. It returns the page size and, after
// the first page, the due time and task ID to continue after. Each queue orders by its due
// timestamp and row ID, so those two values are the cursor.
func ReadPage(r *http.Request) (int, any, any, error) {
	limit := 50
	if value := r.URL.Query().Get("limit"); value != "" {
		n, err := strconv.Atoi(value)
		if err != nil || n < 1 || n > 100 {
			return 0, nil, nil, Problem(400, "invalid_limit")
		}
		limit = n
	}
	value := r.URL.Query().Get("cursor")
	if value == "" {
		return limit, nil, nil, nil
	}
	if len(value) > 256 {
		return 0, nil, nil, Problem(400, "invalid_cursor")
	}
	var cursor TaskCursor
	data, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil || json.Unmarshal(data, &cursor) != nil || cursor.DueAt.IsZero() || !UUIDPattern.MatchString(cursor.TaskID) {
		return 0, nil, nil, Problem(400, "invalid_cursor")
	}
	return limit, cursor.DueAt, cursor.TaskID, nil
}

// NextTaskCursor encodes the cursor for the page after the row with this due time and ID.
func NextTaskCursor(at time.Time, id string) *string {
	data, _ := json.Marshal(TaskCursor{DueAt: at, TaskID: id})
	value := base64.RawURLEncoding.EncodeToString(data)
	return &value
}

// TaskCursor is the decoded form of a queue cursor.
type TaskCursor struct {
	DueAt  time.Time `json:"dueAt"`
	TaskID string    `json:"taskId"`
}
