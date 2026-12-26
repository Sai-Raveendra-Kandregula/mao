package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

type MediaFilterMeta struct {
	HasChapters           bool
	HasSubs               bool
	AudioTrackCount       int
	AudioFormatsJSON      string
	AudioChannelsJSON     string
	AudioLanguagesJSON    string
	SubtitleLanguagesJSON string
	HDRTagsJSON           string
	VideoCodecNorm        string
}

type MovieFilterParams struct {
	Query             string
	Genres            []string
	PersonID          *int
	HasChapters       *bool
	HasCredits        *bool
	HasSubs           *bool
	MultiAudio        *bool
	MultipleFiles     *bool
	DolbyVision       *bool
	Containers        []string
	Resolutions       []string
	HDR               []string
	VideoCodecs       []string
	AudioFormats      []string
	AudioChannels     []string
	AudioLanguages    []string
	SubtitleLanguages []string
	WatchStatus       string
	ProfileID         int
	Decades           []string
	MinRating         *float64
	Sort              string
	Limit             int
	Offset            int
}

type MovieFilterOptions struct {
	Genres            []string
	Containers        []string
	Resolutions       []string
	HDRFormats        []string
	VideoCodecs       []string
	AudioFormats      []string
	AudioChannels     []string
	AudioLanguages    []string
	SubtitleLanguages []string
	Decades           []string
}

func ExtractMediaFilterMeta(mediainfoJSON, chaptersJSON, hdrFormat, videoCodec, audioCodec, audioChannels string) MediaFilterMeta {
	trimmedChapters := strings.TrimSpace(chaptersJSON)
	hasChapters := trimmedChapters != "" && trimmedChapters != "[]" && trimmedChapters != "null"

	videoCodecNorm := normalizeVideoCodec(videoCodec)
	hdrTags := extractHDRTags(hdrFormat)

	audioFormatsMap := make(map[string]bool)
	audioChannelsMap := make(map[string]bool)
	audioLangsMap := make(map[string]bool)
	subLangsMap := make(map[string]bool)

	var hasSubs bool
	var audioTrackCount int

	if strings.TrimSpace(mediainfoJSON) != "" {
		var raw struct {
			Media struct {
				Track []map[string]interface{} `json:"track"`
			} `json:"media"`
		}
		if err := json.Unmarshal([]byte(mediainfoJSON), &raw); err == nil {
			for _, track := range raw.Media.Track {
				trackType, _ := track["@type"].(string)
				switch trackType {
				case "Audio":
					audioTrackCount++
					if codec := resolveAudioTrackCodecForFilter(track); codec != "" {
						audioFormatsMap[codec] = true
					}
					if ch := normalizeChannelLayout(stringField(track, "Channels")); ch != "" {
						audioChannelsMap[ch] = true
					}
					if lang := formatLangCode(firstNonEmpty(stringField(track, "Language"), stringField(track, "Language_String"))); lang != "" {
						audioLangsMap[lang] = true
					}
				case "Text", "Subtitle":
					hasSubs = true
					if lang := formatLangCode(firstNonEmpty(stringField(track, "Language"), stringField(track, "Language_String"))); lang != "" {
						subLangsMap[lang] = true
					}
				}
			}
		}
	}

	if audioTrackCount == 0 && strings.TrimSpace(audioCodec) != "" {
		audioTrackCount = 1
	}
	if len(audioFormatsMap) == 0 && strings.TrimSpace(audioCodec) != "" {
		if codec := resolveCodecStringForFilter(audioCodec); codec != "" {
			audioFormatsMap[codec] = true
		}
	}
	if len(audioChannelsMap) == 0 && strings.TrimSpace(audioChannels) != "" {
		if ch := normalizeChannelLayout(audioChannels); ch != "" {
			audioChannelsMap[ch] = true
		}
	}

	return MediaFilterMeta{
		HasChapters:           hasChapters,
		HasSubs:               hasSubs,
		AudioTrackCount:       audioTrackCount,
		AudioFormatsJSON:      marshalSortedKeys(audioFormatsMap),
		AudioChannelsJSON:     marshalSortedKeys(audioChannelsMap),
		AudioLanguagesJSON:    marshalSortedKeys(audioLangsMap),
		SubtitleLanguagesJSON: marshalSortedKeys(subLangsMap),
		HDRTagsJSON:           marshalSlice(hdrTags),
		VideoCodecNorm:        videoCodecNorm,
	}
}

func (d *DB) backfillMediaFilterMeta(ctx context.Context) error {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT id, COALESCE(mediainfo_json, ''), COALESCE(chapters_json, ''), COALESCE(hdr_format, ''),
		       COALESCE(video_codec, ''), COALESCE(audio_codec, ''), COALESCE(audio_channels, '')
		FROM media_files
		WHERE audio_formats_json IS NULL OR hdr_tags_json IS NULL OR video_codec_norm IS NULL
	`)
	if err != nil {
		return err
	}
	defer rows.Close()

	type pendingRow struct {
		id            int
		mediainfoJSON string
		chaptersJSON  string
		hdrFormat     string
		videoCodec    string
		audioCodec    string
		audioChannels string
	}

	var pending []pendingRow
	for rows.Next() {
		var r pendingRow
		if err := rows.Scan(&r.id, &r.mediainfoJSON, &r.chaptersJSON, &r.hdrFormat, &r.videoCodec, &r.audioCodec, &r.audioChannels); err != nil {
			return err
		}
		pending = append(pending, r)
	}
	if err := rows.Err(); err != nil {
		return err
	}

	for _, r := range pending {
		meta := ExtractMediaFilterMeta(r.mediainfoJSON, r.chaptersJSON, r.hdrFormat, r.videoCodec, r.audioCodec, r.audioChannels)
		_, err := d.conn.ExecContext(ctx, `
			UPDATE media_files
			SET has_chapters = ?,
			    has_subs = ?,
			    audio_track_count = ?,
			    audio_formats_json = ?,
			    audio_channels_json = ?,
			    audio_languages_json = ?,
			    subtitle_languages_json = ?,
			    hdr_tags_json = ?,
			    video_codec_norm = ?
			WHERE id = ?
		`,
			meta.HasChapters,
			meta.HasSubs,
			meta.AudioTrackCount,
			meta.AudioFormatsJSON,
			meta.AudioChannelsJSON,
			meta.AudioLanguagesJSON,
			meta.SubtitleLanguagesJSON,
			meta.HDRTagsJSON,
			meta.VideoCodecNorm,
			r.id,
		)
		if err != nil {
			return err
		}
	}
	return nil
}

func buildMovieFilterWhere(params MovieFilterParams) (string, []interface{}) {
	var conditions []string
	var args []interface{}

	if params.Query != "" {
		conditions = append(conditions, "movies.title LIKE ?")
		args = append(args, "%"+params.Query+"%")
	}

	if len(params.Genres) > 0 {
		placeholders := make([]string, len(params.Genres))
		for i, g := range params.Genres {
			placeholders[i] = "?"
			args = append(args, g)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM json_each(movies.data, '$.genres') WHERE value->>'name' COLLATE NOCASE IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if params.PersonID != nil {
		conditions = append(conditions, `EXISTS (
			SELECT 1 FROM movie_people mp
			WHERE mp.movie_id = movies.id AND mp.person_id = ?
			AND (
				mp.role_type = 'cast'
				OR (
					mp.role_type = 'crew'
					AND EXISTS (
						SELECT 1 FROM json_each(COALESCE(movies.crew_json, '[]')) j
						WHERE json_extract(j.value, '$.id') = mp.person_id
						AND LOWER(COALESCE(json_extract(j.value, '$.job'), '')) IN ('director', 'original music composer', 'music director', 'music', 'composer')
					)
				)
			)
		)`)
		args = append(args, *params.PersonID)
	}

	if params.HasChapters != nil {
		if *params.HasChapters {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.has_chapters = 1)")
		} else {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id) AND NOT EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.has_chapters = 1)")
		}
	}

	if params.HasCredits != nil {
		if *params.HasCredits {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.credits_start_seconds IS NOT NULL)")
		} else {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id) AND NOT EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.credits_start_seconds IS NOT NULL)")
		}
	}

	if params.HasSubs != nil {
		if *params.HasSubs {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.has_subs = 1)")
		} else {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id) AND NOT EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.has_subs = 1)")
		}
	}

	if params.MultiAudio != nil {
		if *params.MultiAudio {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.audio_track_count > 1)")
		} else {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id) AND NOT EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.audio_track_count > 1)")
		}
	}

	if params.MultipleFiles != nil {
		if *params.MultipleFiles {
			conditions = append(conditions, "(SELECT COUNT(*) FROM media_files mf WHERE mf.movie_id = movies.id) > 1")
		} else {
			conditions = append(conditions, "(SELECT COUNT(*) FROM media_files mf WHERE mf.movie_id = movies.id) = 1")
		}
	}

	if params.DolbyVision != nil {
		if *params.DolbyVision {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND EXISTS (SELECT 1 FROM json_each(COALESCE(mf.hdr_tags_json, '[]')) WHERE value = 'Dolby Vision'))")
		} else {
			conditions = append(conditions, "EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id) AND NOT EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND EXISTS (SELECT 1 FROM json_each(COALESCE(mf.hdr_tags_json, '[]')) WHERE value = 'Dolby Vision'))")
		}
	}

	if len(params.Containers) > 0 {
		placeholders := make([]string, len(params.Containers))
		for i, c := range params.Containers {
			placeholders[i] = "?"
			ext := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(c)), ".")
			args = append(args, ext)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND LOWER(LTRIM(mf.extension, '.')) IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if len(params.Resolutions) > 0 {
		var resConds []string
		for _, res := range params.Resolutions {
			r := strings.TrimSpace(res)
			if strings.EqualFold(r, "SD") {
				resConds = append(resConds, "COALESCE(mf.resolution_label, '') NOT IN ('4K UHD', '1080p', '720p')")
			} else {
				resConds = append(resConds, "mf.resolution_label COLLATE NOCASE = ?")
				args = append(args, r)
			}
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND (%s))",
			strings.Join(resConds, " OR "),
		))
	}

	if len(params.HDR) > 0 {
		placeholders := make([]string, len(params.HDR))
		for i, h := range params.HDR {
			placeholders[i] = "?"
			args = append(args, h)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf, json_each(COALESCE(mf.hdr_tags_json, '[]')) WHERE mf.movie_id = movies.id AND value COLLATE NOCASE IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if len(params.VideoCodecs) > 0 {
		placeholders := make([]string, len(params.VideoCodecs))
		for i, vc := range params.VideoCodecs {
			placeholders[i] = "?"
			args = append(args, vc)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf WHERE mf.movie_id = movies.id AND mf.video_codec_norm COLLATE NOCASE IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if len(params.AudioFormats) > 0 {
		placeholders := make([]string, len(params.AudioFormats))
		for i, af := range params.AudioFormats {
			placeholders[i] = "?"
			args = append(args, af)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf, json_each(COALESCE(mf.audio_formats_json, '[]')) WHERE mf.movie_id = movies.id AND value COLLATE NOCASE IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if len(params.AudioChannels) > 0 {
		placeholders := make([]string, len(params.AudioChannels))
		for i, ch := range params.AudioChannels {
			placeholders[i] = "?"
			args = append(args, ch)
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf, json_each(COALESCE(mf.audio_channels_json, '[]')) WHERE mf.movie_id = movies.id AND value COLLATE NOCASE IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if len(params.AudioLanguages) > 0 {
		placeholders := make([]string, len(params.AudioLanguages))
		for i, lang := range params.AudioLanguages {
			placeholders[i] = "?"
			args = append(args, strings.ToUpper(strings.TrimSpace(lang)))
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf, json_each(COALESCE(mf.audio_languages_json, '[]')) WHERE mf.movie_id = movies.id AND UPPER(value) IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if len(params.SubtitleLanguages) > 0 {
		placeholders := make([]string, len(params.SubtitleLanguages))
		for i, lang := range params.SubtitleLanguages {
			placeholders[i] = "?"
			args = append(args, strings.ToUpper(strings.TrimSpace(lang)))
		}
		conditions = append(conditions, fmt.Sprintf(
			"EXISTS (SELECT 1 FROM media_files mf, json_each(COALESCE(mf.subtitle_languages_json, '[]')) WHERE mf.movie_id = movies.id AND UPPER(value) IN (%s))",
			strings.Join(placeholders, ", "),
		))
	}

	if params.WatchStatus != "" && params.ProfileID > 0 {
		switch params.WatchStatus {
		case "watched":
			conditions = append(conditions, "EXISTS (SELECT 1 FROM watch_history wh WHERE wh.movie_id = movies.id AND wh.profile_id = ?)")
			args = append(args, params.ProfileID)
		case "in_progress":
			conditions = append(conditions, "EXISTS (SELECT 1 FROM watch_progress wp WHERE wp.movie_id = movies.id AND wp.profile_id = ? AND wp.position_seconds > 0) AND NOT EXISTS (SELECT 1 FROM watch_history wh WHERE wh.movie_id = movies.id AND wh.profile_id = ?)")
			args = append(args, params.ProfileID, params.ProfileID)
		case "unwatched":
			conditions = append(conditions, "NOT EXISTS (SELECT 1 FROM watch_history wh WHERE wh.movie_id = movies.id AND wh.profile_id = ?) AND NOT EXISTS (SELECT 1 FROM watch_progress wp WHERE wp.movie_id = movies.id AND wp.profile_id = ? AND wp.position_seconds > 0)")
			args = append(args, params.ProfileID, params.ProfileID)
		}
	}

	if len(params.Decades) > 0 {
		var decadeConds []string
		for _, d := range params.Decades {
			switch strings.ToLower(strings.TrimSpace(d)) {
			case "2020s":
				decadeConds = append(decadeConds, "(CAST(SUBSTR(movies.release_date, 1, 4) AS INTEGER) BETWEEN 2020 AND 2029)")
			case "2010s":
				decadeConds = append(decadeConds, "(CAST(SUBSTR(movies.release_date, 1, 4) AS INTEGER) BETWEEN 2010 AND 2019)")
			case "2000s":
				decadeConds = append(decadeConds, "(CAST(SUBSTR(movies.release_date, 1, 4) AS INTEGER) BETWEEN 2000 AND 2009)")
			case "1990s":
				decadeConds = append(decadeConds, "(CAST(SUBSTR(movies.release_date, 1, 4) AS INTEGER) BETWEEN 1990 AND 1999)")
			case "pre_1990":
				decadeConds = append(decadeConds, "(LENGTH(movies.release_date) >= 4 AND CAST(SUBSTR(movies.release_date, 1, 4) AS INTEGER) < 1990)")
			}
		}
		if len(decadeConds) > 0 {
			conditions = append(conditions, "("+strings.Join(decadeConds, " OR ")+")")
		}
	}

	if params.MinRating != nil {
		conditions = append(conditions, "CAST(COALESCE(movies.data->>'vote_average', 0) AS REAL) >= ?")
		args = append(args, *params.MinRating)
	}

	whereClause := ""
	if len(conditions) > 0 {
		whereClause = "WHERE " + strings.Join(conditions, " AND ")
	}
	return whereClause, args
}

func (d *DB) CountMoviesFiltered(ctx context.Context, params MovieFilterParams) (int, error) {
	whereClause, args := buildMovieFilterWhere(params)
	sqlQuery := fmt.Sprintf(`SELECT COUNT(*) FROM movies %s`, whereClause)
	var total int
	err := d.conn.QueryRowContext(ctx, sqlQuery, args...).Scan(&total)
	return total, err
}

func (d *DB) ListMoviesFiltered(ctx context.Context, params MovieFilterParams) ([]MovieSummaryRow, error) {
	limit := params.Limit
	if limit <= 0 {
		limit = 50
	}
	offset := params.Offset
	if offset < 0 {
		offset = 0
	}

	whereClause, args := buildMovieFilterWhere(params)

	orderClause := "ORDER BY movies.created_at DESC, movies.id DESC"
	switch params.Sort {
	case "recently_released":
		orderClause = "ORDER BY movies.release_date DESC, movies.id DESC"
	case "rating":
		orderClause = "ORDER BY CAST(COALESCE(movies.data->>'vote_average', 0) AS REAL) DESC, movies.id DESC"
	case "title_asc":
		orderClause = "ORDER BY movies.title COLLATE NOCASE ASC, movies.id ASC"
	case "title_desc":
		orderClause = "ORDER BY movies.title COLLATE NOCASE DESC, movies.id DESC"
	case "recently_added":
		orderClause = "ORDER BY movies.created_at DESC, movies.id DESC"
	}

	sqlQuery := fmt.Sprintf(`
		SELECT movies.id, movies.title, movies.overview, movies.release_date, COALESCE(movies.data->>'vote_average', 0), movies.data->'images'
		FROM movies
		%s
		%s
		LIMIT ? OFFSET ?
	`, whereClause, orderClause)

	args = append(args, limit, offset)

	rows, err := d.conn.QueryContext(ctx, sqlQuery, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var results []MovieSummaryRow
	for rows.Next() {
		var row MovieSummaryRow
		var imagesRaw sql.NullString
		if err := rows.Scan(&row.ID, &row.Title, &row.Overview, &row.ReleaseDate, &row.VoteAverage, &imagesRaw); err != nil {
			return nil, err
		}
		if imagesRaw.Valid {
			row.ImagesJSON = imagesRaw.String
		}
		results = append(results, row)
	}
	return results, rows.Err()
}

func (d *DB) GetMovieFilterOptions(ctx context.Context) (*MovieFilterOptions, error) {
	genres, err := d.ListGenres(ctx)
	if err != nil {
		return nil, err
	}

	opts := &MovieFilterOptions{
		Genres:            genres,
		Containers:        []string{},
		Resolutions:       []string{},
		HDRFormats:        []string{},
		VideoCodecs:       []string{},
		AudioFormats:      []string{},
		AudioChannels:     []string{},
		AudioLanguages:    []string{},
		SubtitleLanguages: []string{},
		Decades:           []string{},
	}

	// Containers
	if vals, err := d.queryDistinctStrings(ctx, `SELECT DISTINCT UPPER(LTRIM(extension, '.')) FROM media_files WHERE movie_id IS NOT NULL AND extension != '' ORDER BY 1`); err == nil {
		opts.Containers = vals
	}

	// Resolutions (include SD if any file lacks a known HD/4K label)
	resSet := make(map[string]bool)
	if vals, err := d.queryDistinctStrings(ctx, `SELECT DISTINCT CASE WHEN resolution_label IN ('4K UHD', '1080p', '720p') THEN resolution_label ELSE 'SD' END FROM media_files WHERE movie_id IS NOT NULL`); err == nil {
		for _, v := range vals {
			resSet[v] = true
		}
	}
	for _, ordered := range []string{"4K UHD", "1080p", "720p", "SD"} {
		if resSet[ordered] {
			opts.Resolutions = append(opts.Resolutions, ordered)
		}
	}

	// HDR formats
	hdrSet := make(map[string]bool)
	if vals, err := d.queryDistinctJSONElements(ctx, `SELECT DISTINCT j.value FROM media_files mf, json_each(COALESCE(mf.hdr_tags_json, '[]')) j WHERE mf.movie_id IS NOT NULL`); err == nil {
		for _, v := range vals {
			hdrSet[v] = true
		}
	}
	for _, ordered := range []string{"Dolby Vision", "HDR10+", "HDR10", "HLG", "HDR", "SDR"} {
		if hdrSet[ordered] {
			opts.HDRFormats = append(opts.HDRFormats, ordered)
		}
	}

	// Video codecs
	if vals, err := d.queryDistinctStrings(ctx, `SELECT DISTINCT video_codec_norm FROM media_files WHERE movie_id IS NOT NULL AND COALESCE(video_codec_norm, '') != '' ORDER BY 1`); err == nil {
		opts.VideoCodecs = vals
	}

	// Audio formats
	afSet := make(map[string]bool)
	if vals, err := d.queryDistinctJSONElements(ctx, `SELECT DISTINCT j.value FROM media_files mf, json_each(COALESCE(mf.audio_formats_json, '[]')) j WHERE mf.movie_id IS NOT NULL`); err == nil {
		for _, v := range vals {
			afSet[v] = true
		}
	}
	for _, ordered := range []string{"TrueHD Atmos", "TrueHD", "DD+ Atmos", "Atmos", "DTS:X", "DTS-HD MA", "DTS-HD", "DTS", "DD+", "DD", "FLAC", "AAC", "Opus", "PCM"} {
		if afSet[ordered] {
			opts.AudioFormats = append(opts.AudioFormats, ordered)
			delete(afSet, ordered)
		}
	}
	for extra := range afSet {
		opts.AudioFormats = append(opts.AudioFormats, extra)
	}

	// Audio channels
	chSet := make(map[string]bool)
	if vals, err := d.queryDistinctJSONElements(ctx, `SELECT DISTINCT j.value FROM media_files mf, json_each(COALESCE(mf.audio_channels_json, '[]')) j WHERE mf.movie_id IS NOT NULL`); err == nil {
		for _, v := range vals {
			chSet[v] = true
		}
	}
	for _, ordered := range []string{"7.1", "5.1", "2.0", "1.0"} {
		if chSet[ordered] {
			opts.AudioChannels = append(opts.AudioChannels, ordered)
			delete(chSet, ordered)
		}
	}
	for extra := range chSet {
		opts.AudioChannels = append(opts.AudioChannels, extra)
	}

	// Audio & Subtitle languages
	if vals, err := d.queryDistinctJSONElements(ctx, `SELECT DISTINCT UPPER(j.value) FROM media_files mf, json_each(COALESCE(mf.audio_languages_json, '[]')) j WHERE mf.movie_id IS NOT NULL AND j.value != '' ORDER BY 1`); err == nil {
		opts.AudioLanguages = vals
	}
	if vals, err := d.queryDistinctJSONElements(ctx, `SELECT DISTINCT UPPER(j.value) FROM media_files mf, json_each(COALESCE(mf.subtitle_languages_json, '[]')) j WHERE mf.movie_id IS NOT NULL AND j.value != '' ORDER BY 1`); err == nil {
		opts.SubtitleLanguages = vals
	}

	// Decades
	decSet := make(map[string]bool)
	if years, err := d.queryDistinctStrings(ctx, `SELECT DISTINCT SUBSTR(release_date, 1, 4) FROM movies WHERE LENGTH(release_date) >= 4`); err == nil {
		for _, yStr := range years {
			y, convErr := strconv.Atoi(yStr)
			if convErr != nil {
				continue
			}
			switch {
			case y >= 2020:
				decSet["2020s"] = true
			case y >= 2010:
				decSet["2010s"] = true
			case y >= 2000:
				decSet["2000s"] = true
			case y >= 1990:
				decSet["1990s"] = true
			default:
				decSet["pre_1990"] = true
			}
		}
	}
	for _, ordered := range []string{"2020s", "2010s", "2000s", "1990s", "pre_1990"} {
		if decSet[ordered] {
			opts.Decades = append(opts.Decades, ordered)
		}
	}

	return opts, nil
}

func (d *DB) queryDistinctStrings(ctx context.Context, q string) ([]string, error) {
	rows, err := d.conn.QueryContext(ctx, q)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	res := []string{}
	for rows.Next() {
		var val sql.NullString
		if err := rows.Scan(&val); err != nil {
			return nil, err
		}
		if val.Valid && strings.TrimSpace(val.String) != "" {
			res = append(res, val.String)
		}
	}
	return res, rows.Err()
}

func (d *DB) queryDistinctJSONElements(ctx context.Context, q string) ([]string, error) {
	return d.queryDistinctStrings(ctx, q)
}

func normalizeVideoCodec(codec string) string {
	c := strings.ToLower(strings.TrimSpace(codec))
	switch {
	case c == "":
		return ""
	case strings.Contains(c, "hevc") || strings.Contains(c, "265"):
		return "HEVC"
	case strings.Contains(c, "avc") || strings.Contains(c, "264"):
		return "H.264"
	case strings.Contains(c, "av1"):
		return "AV1"
	case strings.Contains(c, "vp9"):
		return "VP9"
	case strings.Contains(c, "vp8"):
		return "VP8"
	case strings.Contains(c, "mpeg-4") || strings.Contains(c, "mpeg4"):
		return "MPEG-4"
	default:
		return strings.ToUpper(strings.TrimSpace(codec))
	}
}

func extractHDRTags(hdrFormat string) []string {
	hdrLower := strings.ToLower(hdrFormat)
	found := make(map[string]bool)
	if strings.Contains(hdrLower, "dolby vision") || strings.Contains(hdrLower, "dovi") {
		found["Dolby Vision"] = true
	}
	if strings.Contains(hdrLower, "hdr10+") || strings.Contains(hdrLower, "smpte st 2094") {
		found["HDR10+"] = true
	}
	hdrWithoutPlus := strings.ReplaceAll(hdrLower, "hdr10+", "")
	if strings.Contains(hdrWithoutPlus, "hdr10") || strings.Contains(hdrLower, "smpte st 2086") {
		found["HDR10"] = true
	} else if strings.Contains(hdrLower, "hdr") && !found["HDR10"] && !found["HDR10+"] {
		found["HDR"] = true
	}
	if strings.Contains(hdrLower, "hlg") {
		found["HLG"] = true
	}
	if len(found) == 0 {
		return []string{"SDR"}
	}
	var out []string
	for _, ordered := range []string{"Dolby Vision", "HDR10+", "HDR10", "HLG", "HDR"} {
		if found[ordered] {
			out = append(out, ordered)
		}
	}
	return out
}

func normalizeChannelLayout(ch string) string {
	s := strings.TrimSpace(ch)
	switch s {
	case "8", "7.1":
		return "7.1"
	case "6", "5.1":
		return "5.1"
	case "2", "2.0":
		return "2.0"
	case "1", "1.0":
		return "1.0"
	default:
		return s
	}
}

func formatLangCode(lang string) string {
	l := strings.TrimSpace(lang)
	if l == "" {
		return ""
	}
	if len(l) <= 3 {
		return strings.ToUpper(l)
	}
	switch strings.ToLower(l) {
	case "english":
		return "EN"
	case "spanish":
		return "ES"
	case "japanese":
		return "JA"
	case "french":
		return "FR"
	case "german":
		return "DE"
	case "italian":
		return "IT"
	case "korean":
		return "KO"
	case "chinese", "mandarin", "cantonese":
		return "ZH"
	case "hindi":
		return "HI"
	case "portuguese":
		return "PT"
	case "russian":
		return "RU"
	default:
		return strings.ToUpper(l[:3])
	}
}

func stringField(m map[string]interface{}, key string) string {
	v, _ := m[key].(string)
	return v
}

func firstNonEmpty(a, b string) string {
	if strings.TrimSpace(a) != "" {
		return a
	}
	return b
}

func marshalSortedKeys(m map[string]bool) string {
	keys := make([]string, 0, len(m))
	for k := range m {
		if k != "" {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	return marshalSlice(keys)
}

func marshalSlice(s []string) string {
	if len(s) == 0 {
		return "[]"
	}
	b, err := json.Marshal(s)
	if err != nil {
		return "[]"
	}
	return string(b)
}

func resolveAudioTrackCodecForFilter(track map[string]interface{}) string {
	tech := strings.ToLower(strings.Join([]string{
		stringField(track, "Format"),
		stringField(track, "Format_Commercial_IfAny"),
		stringField(track, "Format_Profile"),
		stringField(track, "Format_AdditionalFeatures"),
		stringField(track, "CodecID"),
	}, " "))
	features := stringField(track, "Format_AdditionalFeatures")
	profile := stringField(track, "Format_Profile")

	if strings.Contains(tech, "atmos") || strings.Contains(tech, "joc") || strings.Contains(features, "16-ch") {
		if strings.Contains(tech, "truehd") || strings.Contains(tech, "mlp") {
			return "TrueHD Atmos"
		}
		if strings.Contains(tech, "e-ac-3") || strings.Contains(tech, "eac3") || strings.Contains(tech, "digital plus") || strings.Contains(tech, "dd+") {
			return "DD+ Atmos"
		}
		return "Atmos"
	}
	if strings.Contains(tech, "truehd") || strings.Contains(tech, "mlp") {
		return "TrueHD"
	}
	if strings.Contains(tech, "dts:x") || strings.Contains(tech, "dts-x") || strings.Contains(tech, "xll x") {
		return "DTS:X"
	}
	if strings.Contains(tech, "master audio") || strings.Contains(tech, "dts-hd ma") || strings.Contains(tech, "xll") || strings.Contains(profile, "MA") {
		return "DTS-HD MA"
	}
	if strings.Contains(tech, "dts-hd") || strings.Contains(tech, "hra") || strings.Contains(tech, "high resolution") {
		return "DTS-HD"
	}
	if strings.Contains(tech, "dts") {
		return "DTS"
	}
	if strings.Contains(tech, "e-ac-3") || strings.Contains(tech, "eac3") || strings.Contains(tech, "digital plus") {
		return "DD+"
	}
	if strings.Contains(tech, "ac-3") || strings.Contains(tech, "ac3") || strings.Contains(tech, "dolby digital") {
		return "DD"
	}
	if strings.Contains(tech, "flac") {
		return "FLAC"
	}
	if strings.Contains(tech, "aac") {
		return "AAC"
	}
	if strings.Contains(tech, "pcm") {
		return "PCM"
	}
	if strings.Contains(tech, "opus") {
		return "Opus"
	}
	if strings.Contains(tech, "vorbis") {
		return "Vorbis"
	}
	return ""
}

func resolveCodecStringForFilter(audioCodec string) string {
	combined := strings.ToLower(audioCodec)
	switch {
	case strings.Contains(combined, "atmos") && (strings.Contains(combined, "truehd") || strings.Contains(combined, "mlp")):
		return "TrueHD Atmos"
	case strings.Contains(combined, "atmos") && (strings.Contains(combined, "digital plus") || strings.Contains(combined, "dd+") || strings.Contains(combined, "e-ac-3")):
		return "DD+ Atmos"
	case strings.Contains(combined, "atmos"):
		return "Atmos"
	case strings.Contains(combined, "truehd") || strings.Contains(combined, "mlp"):
		return "TrueHD"
	case strings.Contains(combined, "dts:x") || strings.Contains(combined, "dts-x"):
		return "DTS:X"
	case strings.Contains(combined, "master audio") || strings.Contains(combined, "dts-hd ma"):
		return "DTS-HD MA"
	case strings.Contains(combined, "dts-hd") || strings.Contains(combined, "hra") || strings.Contains(combined, "high resolution"):
		return "DTS-HD"
	case strings.Contains(combined, "dts"):
		return "DTS"
	case strings.Contains(combined, "e-ac-3") || strings.Contains(combined, "eac3") || strings.Contains(combined, "digital plus") || strings.Contains(combined, "dd+"):
		return "DD+"
	case strings.Contains(combined, "ac-3") || strings.Contains(combined, "ac3") || strings.Contains(combined, "dolby digital") || strings.Contains(combined, "dd"):
		return "DD"
	case strings.Contains(combined, "flac"):
		return "FLAC"
	case strings.Contains(combined, "aac"):
		return "AAC"
	case strings.Contains(combined, "pcm"):
		return "PCM"
	case strings.Contains(combined, "opus"):
		return "Opus"
	case strings.Contains(combined, "vorbis"):
		return "Vorbis"
	default:
		return ""
	}
}
