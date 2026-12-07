package staff

import (
	"context"
	"net/mail"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/nyashahama/casebaton/internal/staff/outbox"
)

func TestRenderEmailCarriesNoPatientDetails(t *testing.T) {
	invite, err := outbox.RenderEmail(outbox.EmailInvitation, map[string]string{
		"to": "new@hospital.example", "name": "Ama", "inviter": "Kabelo R.", "role": "theatre_clerk",
	}, "F1", "https://staff.example")
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"Ama", "Kabelo R.", "theatre clerk", "https://staff.example/auth/login", "new@hospital.example"} {
		if !strings.Contains(invite.Text, want) {
			t.Fatalf("invitation lacks %q:\n%s", want, invite.Text)
		}
	}
	work, err := outbox.RenderEmail(outbox.EmailWork, map[string]string{"to": "clerk@hospital.example", "name": "Thandi", "count": "1"}, "F1", "https://staff.example")
	if err != nil || work.Subject != "CaseBaton: 1 new item of work for you" || !strings.Contains(work.Text, "no patient details") {
		t.Fatalf("work notice: %v %+v", err, work)
	}
	if _, err := outbox.RenderEmail(outbox.EmailWork, map[string]string{"to": "bad\r\nBcc: x@y.z"}, "F1", ""); err == nil {
		t.Fatal("a recipient with a line break must be refused")
	}
	if _, err := outbox.RenderEmail("email.other", map[string]string{"to": "a@b.example"}, "F1", ""); err == nil {
		t.Fatal("an unknown event must be refused")
	}
}

func TestDirectoryMailerWritesPrivateMessage(t *testing.T) {
	dir := t.TempDir()
	mailer := outbox.DirectoryMailer{Dir: dir, From: mail.Address{Name: "CaseBaton", Address: "staff@rehearsal.casebaton.test"}}
	if err := mailer.Send(context.Background(), outbox.Email{To: "a@b.example", Subject: "Hellö", Text: "one\ntwo\n"}); err != nil {
		t.Fatal(err)
	}
	files, _ := filepath.Glob(filepath.Join(dir, "*.eml"))
	if len(files) != 1 {
		t.Fatalf("want one message, got %v", files)
	}
	info, _ := os.Stat(files[0])
	raw, _ := os.ReadFile(files[0])
	text := string(raw)
	if info.Mode().Perm() != 0o600 || !strings.Contains(text, "To: a@b.example\r\n") ||
		!strings.Contains(text, "Subject: =?utf-8?q?Hell=C3=B6?=\r\n") || !strings.HasSuffix(text, "\r\n\r\none\r\ntwo\r\n") {
		t.Fatalf("message %o:\n%q", info.Mode().Perm(), text)
	}
}
