package api

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"mao/internal/db"
)

func TestSearchMoviesEndpointAndPriority(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	imagesDir := t.TempDir()
	server := NewServer(database, nil, nil)
	router, err := SetupRouter(server, imagesDir)
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}

	setupPayload := SetupServerRequest{
		ServerName:       "TestServer",
		AdminUsername:    "admin",
		AdminPassword:    "password123",
		AdminProfileName: "Owner",
	}
	b, _ := json.Marshal(setupPayload)
	wSetup := httptest.NewRecorder()
	reqSetup, _ := http.NewRequest("POST", "/api/auth/setup", bytes.NewReader(b))
	reqSetup.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(wSetup, reqSetup)
	if wSetup.Code != http.StatusOK {
		t.Fatalf("expected 200 for setup, got %d: %s", wSetup.Code, wSetup.Body.String())
	}
	var authRes AuthLoginResponse
	if err := json.Unmarshal(wSetup.Body.Bytes(), &authRes); err != nil {
		t.Fatalf("failed to unmarshal setup response: %v", err)
	}

	ctx := context.Background()

	// Insert movies matching "Matrix" / "Atmos" / etc. at different priority tiers:
	// 1: Title match ("Matrix")
	// 2: Genre match ("Matrix" genre)
	// 3: Language match ("Japanese" / "ja")
	// 4: Tags/Keywords match ("matrix")
	// 5: Cast match ("Matrix")
	// 6: Video quality match ("4K UHD")
	// 7: Audio codec match ("Atmos")
	movies := []struct {
		id      int
		details MovieDetails
	}{
		{
			id: 1,
			details: MovieDetails{
				Id:               1,
				Title:            "The Matrix",
				OriginalLanguage: ptr("en"),
				Genres:           []Genre{{Id: 1, Name: "Action"}},
				Images:           MovieImages{},
			},
		},
		{
			id: 2,
			details: MovieDetails{
				Id:               2,
				Title:            "Genre Match Movie",
				OriginalLanguage: ptr("en"),
				Genres:           []Genre{{Id: 2, Name: "Matrix"}},
				Images:           MovieImages{},
			},
		},
		{
			id: 3,
			details: MovieDetails{
				Id:               3,
				Title:            "Tag Match Movie",
				OriginalLanguage: ptr("en"),
				Genres:           []Genre{{Id: 1, Name: "Drama"}},
				Tags:             &[]string{"matrix"},
				Images:           MovieImages{},
			},
		},
		{
			id: 4,
			details: MovieDetails{
				Id:               4,
				Title:            "Cast Match Movie",
				OriginalLanguage: ptr("en"),
				Genres:           []Genre{{Id: 1, Name: "Drama"}},
				Cast:             []CastMember{{Id: 10, Name: "Matrix Actor", Character: "Hero"}},
				Images:           MovieImages{},
			},
		},
	}

	for _, m := range movies {
		rawBytes, _ := json.Marshal(m.details)
		var rawMap map[string]interface{}
		_ = json.Unmarshal(rawBytes, &rawMap)
		if err := database.SaveMovie(ctx, m.id, rawMap); err != nil {
			t.Fatalf("SaveMovie(%d) failed: %v", m.id, err)
		}
	}

	// 1. Empty query returns 0 results and randomized recommendations (<= 25)
	wEmpty := httptest.NewRecorder()
	reqEmpty, _ := http.NewRequest("GET", "/api/movies/search", nil)
	reqEmpty.Header.Set("Authorization", "Bearer "+authRes.Token)
	router.ServeHTTP(wEmpty, reqEmpty)
	if wEmpty.Code != http.StatusOK {
		t.Fatalf("expected 200 for empty search, got %d: %s", wEmpty.Code, wEmpty.Body.String())
	}
	var emptyRes MovieSearchResponse
	if err := json.Unmarshal(wEmpty.Body.Bytes(), &emptyRes); err != nil {
		t.Fatalf("failed to unmarshal empty search response: %v", err)
	}
	if len(emptyRes.Results) != 0 {
		t.Fatalf("expected 0 results for empty query, got %d", len(emptyRes.Results))
	}
	if len(emptyRes.Suggestions) == 0 || len(emptyRes.Suggestions) > maxSearchSuggestions {
		t.Fatalf("expected 1..25 default suggestions, got %d", len(emptyRes.Suggestions))
	}

	// 2. Query "matrix" returns results in priority order: Title (1) > Genre (2) > Tags (3) > Cast (4)
	wQuery := httptest.NewRecorder()
	reqQuery, _ := http.NewRequest("GET", "/api/movies/search?q=matrix", nil)
	reqQuery.Header.Set("Authorization", "Bearer "+authRes.Token)
	router.ServeHTTP(wQuery, reqQuery)
	if wQuery.Code != http.StatusOK {
		t.Fatalf("expected 200 for query search, got %d: %s", wQuery.Code, wQuery.Body.String())
	}
	var queryRes MovieSearchResponse
	if err := json.Unmarshal(wQuery.Body.Bytes(), &queryRes); err != nil {
		t.Fatalf("failed to unmarshal query search response: %v", err)
	}
	if len(queryRes.Results) != 4 {
		t.Fatalf("expected 4 results for 'matrix', got %d", len(queryRes.Results))
	}
	expectedOrder := []int{1, 2, 3, 4}
	for i, wantID := range expectedOrder {
		if queryRes.Results[i].ItemType != SearchResultItemTypeMovie {
			t.Fatalf("result[%d] item_type = %s, want movie", i, queryRes.Results[i].ItemType)
		}
		m, err := queryRes.Results[i].Item.AsMovieSummary()
		if err != nil {
			t.Fatalf("result[%d] failed to decode MovieSummary: %v", i, err)
		}
		if m.Id != wantID {
			t.Fatalf("result[%d] = id %d (%s), want id %d", i, m.Id, m.Title, wantID)
		}
	}

	// 3. Substring/prefix matching for keywords: "space" matches both "space" and "space travel"
	for _, m := range []struct {
		id  int
		kws []string
	}{
		{id: 10, kws: []string{"space"}},
		{id: 11, kws: []string{"space travel", "alien"}},
	} {
		details := MovieDetails{
			Id:       m.id,
			Title:    "Keyword Movie",
			Genres:   []Genre{{Id: 1, Name: "Sci-Fi"}},
			Images:   MovieImages{},
		}
		rawBytes, _ := json.Marshal(details)
		var rawMap map[string]interface{}
		_ = json.Unmarshal(rawBytes, &rawMap)
		rawMap["keywords"] = m.kws
		if err := database.SaveMovie(ctx, m.id, rawMap); err != nil {
			t.Fatalf("SaveMovie(%d) failed: %v", m.id, err)
		}
	}

	wSpace := httptest.NewRecorder()
	reqSpace, _ := http.NewRequest("GET", "/api/movies/search?q=space", nil)
	reqSpace.Header.Set("Authorization", "Bearer "+authRes.Token)
	router.ServeHTTP(wSpace, reqSpace)
	if wSpace.Code != http.StatusOK {
		t.Fatalf("expected 200 for space search, got %d: %s", wSpace.Code, wSpace.Body.String())
	}
	var spaceRes MovieSearchResponse
	if err := json.Unmarshal(wSpace.Body.Bytes(), &spaceRes); err != nil {
		t.Fatalf("failed to unmarshal space search response: %v", err)
	}
	if len(spaceRes.Results) != 2 {
		t.Fatalf("expected 2 results for 'space' keyword match, got %+v", spaceRes.Results)
	}
	m0, err0 := spaceRes.Results[0].Item.AsMovieSummary()
	m1, err1 := spaceRes.Results[1].Item.AsMovieSummary()
	if err0 != nil || err1 != nil || m0.Id != 10 || m1.Id != 11 {
		t.Fatalf("expected [10, 11] for 'space' keyword match, got %+v", spaceRes.Results)
	}
}

func TestSearchShowsEndpoint(t *testing.T) {
	database, err := db.Open(":memory:")
	if err != nil {
		t.Fatalf("failed to open in-memory db: %v", err)
	}
	defer database.Close()

	server := NewServer(database, nil, nil)
	router, err := SetupRouter(server, t.TempDir())
	if err != nil {
		t.Fatalf("failed to setup router: %v", err)
	}
	ctx := context.Background()

	setupPayload := SetupServerRequest{
		ServerName:       "TestServer",
		AdminUsername:    "admin",
		AdminPassword:    "password123",
		AdminProfileName: "Owner",
	}
	b, _ := json.Marshal(setupPayload)
	wSetup := httptest.NewRecorder()
	reqSetup, _ := http.NewRequest("POST", "/api/auth/setup", bytes.NewReader(b))
	reqSetup.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(wSetup, reqSetup)
	if wSetup.Code != http.StatusOK {
		t.Fatalf("setup failed: %d %s", wSetup.Code, wSetup.Body.String())
	}
	var authRes struct {
		Token string `json:"token"`
	}
	_ = json.Unmarshal(wSetup.Body.Bytes(), &authRes)

	showJSON := []byte(`{"id":1396,"name":"Breaking Bad","overview":"Chemistry teacher turns to crime.","first_air_date":"2008-01-20","vote_average":8.9,"genres":[{"id":18,"name":"Drama"}]}`)
	if err := database.UpsertShow(ctx, 1396, showJSON); err != nil {
		t.Fatalf("UpsertShow failed: %v", err)
	}
	lib, err := database.CreateLibrary(ctx, "TV", "/tv")
	if err != nil {
		t.Fatal(err)
	}
	seasonID, err := database.UpsertSeason(ctx, &db.Season{ShowID: 1396, SeasonNumber: 1, Name: "Season 1", Data: []byte(`{"season_number":1,"name":"Season 1"}`)})
	if err != nil {
		t.Fatal(err)
	}
	epID, err := database.UpsertEpisode(ctx, &db.Episode{ShowID: 1396, SeasonID: seasonID, SeasonNumber: 1, EpisodeNumber: 1, Name: "Pilot", Data: []byte(`{"episode_number":1,"name":"Pilot"}`)})
	if err != nil {
		t.Fatal(err)
	}
	if err := database.UpsertMediaFile(ctx, &db.MediaFile{
		LibraryID: lib.ID,
		EpisodeID: &epID,
		FilePath:  "/tv/Breaking Bad/S01E01.mkv",
		FileName:  "S01E01.mkv",
		FileSize:  1000,
	}); err != nil {
		t.Fatal(err)
	}

	w := httptest.NewRecorder()
	req, _ := http.NewRequest("GET", "/api/movies/search?q=Breaking", nil)
	req.Header.Set("Authorization", "Bearer "+authRes.Token)
	router.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}
	var res MovieSearchResponse
	if err := json.Unmarshal(w.Body.Bytes(), &res); err != nil {
		t.Fatal(err)
	}
	if len(res.Results) != 1 || res.Total != 1 {
		t.Fatalf("expected 1 unified result (total=1), got len=%d total=%d", len(res.Results), res.Total)
	}
	if res.Results[0].ItemType != SearchResultItemTypeShow {
		t.Fatalf("expected item_type=show, got %s", res.Results[0].ItemType)
	}
	show, err := res.Results[0].Item.AsShowSummary()
	if err != nil || show.Id != 1396 {
		t.Fatalf("expected show id 1396 (Breaking Bad), got %+v (err=%v)", show, err)
	}
}
