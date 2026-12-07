package offers

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/nyashahama/casebaton/internal/staff/core"
)

// BookingEffectJournal creates a marker outside the workflow database.
type BookingEffectJournal interface {
	MarkBooking(ctx context.Context, facilityID, operationKey string, generation int64) (reference string, fresh bool, err error)
}

// ContactEffectJournal marks a possible one-time patient contact authorisation.
type ContactEffectJournal interface {
	MarkContact(ctx context.Context, facilityID, effectKey string, generation int64) (reference string, fresh bool, err error)
}

// DirectoryBookingJournal is the local rehearsal implementation.
type DirectoryBookingJournal struct {
	root *os.Root
}

// OpenBookingJournal opens an existing private directory. Missing state must stop issuance.
func OpenBookingJournal(directory string) (*DirectoryBookingJournal, error) {
	if !filepath.IsAbs(directory) {
		return nil, errors.New("use an absolute path for the booking journal")
	}
	root, err := os.OpenRoot(directory)
	if err != nil {
		return nil, err
	}
	info, err := root.Stat(".")
	if err != nil || info.Mode().Perm() != 0700 {
		root.Close()
		return nil, errors.New("the booking journal directory must have mode 0700")
	}
	journal := &DirectoryBookingJournal{root: root}
	if _, err := journal.generation(); err != nil {
		root.Close()
		return nil, err
	}
	return journal, nil
}

func (j *DirectoryBookingJournal) Close() error { return j.root.Close() }

func (j *DirectoryBookingJournal) generation() (int64, error) {
	value, err := j.root.ReadFile("generation")
	if err != nil {
		return 0, err
	}
	generation, err := strconv.ParseInt(strings.TrimSpace(string(value)), 10, 64)
	if err != nil || generation < 1 {
		return 0, errors.New("invalid booking journal generation")
	}
	return generation, nil
}

func (j *DirectoryBookingJournal) MarkBooking(ctx context.Context, facilityID, operationKey string, generation int64) (string, bool, error) {
	return j.markEffect(ctx, facilityID, operationKey, "booking", generation)
}

func (j *DirectoryBookingJournal) MarkContact(ctx context.Context, facilityID, effectKey string, generation int64) (string, bool, error) {
	return j.markEffect(ctx, facilityID, effectKey, "contact", generation)
}

func (j *DirectoryBookingJournal) markEffect(ctx context.Context, facilityID, effectKey, kind string, generation int64) (string, bool, error) {
	if err := ctx.Err(); err != nil {
		return "", false, err
	}
	if !core.UUIDPattern.MatchString(facilityID) || !core.UUIDPattern.MatchString(effectKey) {
		return "", false, errors.New("invalid effect marker key")
	}
	current, err := j.generation()
	if err != nil || current != generation {
		return "", false, errors.New("booking journal generation does not match the staff session")
	}

	// Leave even partial markers in place. A crash or uncertain write must prevent a second instruction.
	name := facilityID + "-" + effectKey + "." + kind
	file, err := j.root.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if errors.Is(err, os.ErrExist) {
		return name, false, nil
	}
	if err != nil {
		return "", false, err
	}
	_, writeErr := fmt.Fprintln(file, generation)
	syncErr := file.Sync()
	closeErr := file.Close()
	if err := errors.Join(writeErr, syncErr, closeErr); err != nil {
		return "", false, err
	}
	dir, err := j.root.Open(".")
	if err != nil {
		return "", false, err
	}
	syncErr, closeErr = dir.Sync(), dir.Close()
	if err := errors.Join(syncErr, closeErr); err != nil {
		return "", false, err
	}
	current, err = j.generation()
	if err != nil || current != generation {
		return "", false, errors.New("booking journal generation changed while marking the operation")
	}
	if err := ctx.Err(); err != nil {
		return "", false, err
	}
	return name, true, nil
}

// Effects carries the journal to the endpoints that can set a hospital change in motion:
// booking instructions, patient contact and recovery. A nil journal issues no instructions.
type Effects struct {
	Journal BookingEffectJournal
}
