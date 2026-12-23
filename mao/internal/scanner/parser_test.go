package scanner

import (
	"context"
	"testing"
)

func TestParseFileNameAndNormalizeTitle(t *testing.T) {
	p1 := ParseFileName("/media/Movies/Interstellar.2014.2160p.UHD.BluRay.x265-FGT.mkv")
	if p1.Title != "Interstellar" || p1.Year == nil || *p1.Year != 2014 {
		t.Fatalf("unexpected parse result: %+v", p1)
	}

	// Generic filename falls back to parent directory name
	p2 := ParseFileName("/media/Movies/Dune (2021)/movie.mkv")
	if p2.Title != "Dune" || p2.Year == nil || *p2.Year != 2021 {
		t.Fatalf("unexpected generic fallback result: %+v", p2)
	}

	// Without year
	p3 := ParseFileName("/media/Movies/Arrival.1080p.WEB-DL.mkv")
	if p3.Title != "Arrival" || p3.Year != nil {
		t.Fatalf("unexpected no-year parse result: %+v", p3)
	}

	if norm := NormalizeTitle("Spider-Man: No Way Home!"); norm != "spidermannowayhome" {
		t.Fatalf("unexpected NormalizeTitle: %q", norm)
	}
}

func TestStrictMatchGuards(t *testing.T) {
	y := 2014
	if res, err := StrictMatch(context.Background(), nil, ParsedMedia{Title: "Interstellar", Year: &y}); err != nil || res != nil {
		t.Fatalf("expected nil, nil for nil client, got %+v, %v", res, err)
	}
}
