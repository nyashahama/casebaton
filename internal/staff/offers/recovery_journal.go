package offers

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

type recordedMarker struct {
	key, kind, reference string
	createdAt            time.Time
}

type recoveryJournal interface {
	Generation(ctx context.Context) (int64, error)
	markers(ctx context.Context, facilityID string) ([]recordedMarker, error)
}

func (j *DirectoryBookingJournal) Generation(ctx context.Context) (int64, error) {
	if err := ctx.Err(); err != nil {
		return 0, err
	}
	return j.generation()
}

func (j *DirectoryBookingJournal) markers(ctx context.Context, facilityID string) ([]recordedMarker, error) {
	dir, err := j.root.Open(".")
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	files, err := dir.ReadDir(-1)
	if err != nil {
		return nil, err
	}
	var markers []recordedMarker
	for _, file := range files {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		suffix, matches := strings.CutPrefix(file.Name(), facilityID+"-")
		if !matches {
			continue
		}
		key, kind, matches := strings.Cut(suffix, ".")
		if !matches || !core.UUIDPattern.MatchString(key) || (kind != "booking" && kind != "contact") {
			continue
		}
		info, err := file.Info()
		if err != nil || !info.Mode().IsRegular() {
			return nil, errors.New("journal marker cannot be inspected")
		}
		// The name alone is evidence of a possible effect, even after a partial file write.
		markers = append(markers, recordedMarker{key: key, kind: kind, reference: file.Name(), createdAt: info.ModTime()})
	}
	return markers, nil
}

// StaffGeneration reads the recovery generation from the journal. Without a recovery journal it is 1.
func StaffGeneration(ctx context.Context, effects BookingEffectJournal) (int64, error) {
	journal, ok := effects.(recoveryJournal)
	if !ok {
		return 1, nil
	}
	generation, err := journal.Generation(ctx)
	if err != nil {
		return 0, core.Problem(http.StatusServiceUnavailable, "recovery_journal_unavailable")
	}
	return generation, nil
}

func requireEffectsOpen(a core.Actor) error {
	if a.EffectsFenced {
		return core.Problem(http.StatusConflict, "effects_fenced")
	}
	return nil
}
