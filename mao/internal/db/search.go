package db

import (
	"context"
	"database/sql"
	"encoding/json"
	"strings"
)

// SearchableMovie holds a cached movie's JSON payload alongside aggregated media file attributes.
type SearchableMovie struct {
	ID             int
	DataJSON       string
	VideoQualities []string
	AudioCodecs    []string
	AudioLanguages []string
}

// ListSearchableMovies returns all cached movies with aggregated video quality and audio codec terms
// from their matched media files.
func (d *DB) ListSearchableMovies(ctx context.Context) ([]SearchableMovie, error) {
	rows, err := d.conn.QueryContext(ctx, `
		SELECT m.id, m.data
		FROM movies m
		ORDER BY m.id ASC
	`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	movies := make([]SearchableMovie, 0)
	byID := make(map[int]int)
	for rows.Next() {
		var id int
		var dataJSON string
		if err := rows.Scan(&id, &dataJSON); err != nil {
			return nil, err
		}
		byID[id] = len(movies)
		movies = append(movies, SearchableMovie{
			ID:       id,
			DataJSON: dataJSON,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	mfRows, err := d.conn.QueryContext(ctx, `
		SELECT
			movie_id,
			COALESCE(resolution_label, ''),
			COALESCE(resolution, ''),
			COALESCE(hdr_format, ''),
			COALESCE(video_codec_norm, ''),
			COALESCE(video_codec, ''),
			COALESCE(audio_codec, ''),
			COALESCE(audio_channels, ''),
			COALESCE(audio_formats_json, '[]'),
			COALESCE(hdr_tags_json, '[]'),
			COALESCE(audio_languages_json, '[]')
		FROM media_files
		WHERE movie_id IS NOT NULL
	`)
	if err != nil {
		return nil, err
	}
	defer mfRows.Close()

	for mfRows.Next() {
		var (
			movieID         sql.NullInt64
			resLabel        string
			res             string
			hdrFormat       string
			videoCodecNorm  string
			videoCodec      string
			audioCodec      string
			audioChannels   string
			audioFormatsJS  string
			hdrTagsJS       string
			audioLangsJS    string
		)
		if err := mfRows.Scan(
			&movieID,
			&resLabel,
			&res,
			&hdrFormat,
			&videoCodecNorm,
			&videoCodec,
			&audioCodec,
			&audioChannels,
			&audioFormatsJS,
			&hdrTagsJS,
			&audioLangsJS,
		); err != nil {
			return nil, err
		}
		if !movieID.Valid {
			continue
		}
		idx, ok := byID[int(movieID.Int64)]
		if !ok {
			continue
		}

		for _, v := range []string{resLabel, res, hdrFormat, videoCodecNorm, videoCodec} {
			v = strings.TrimSpace(v)
			if v != "" {
				movies[idx].VideoQualities = appendUnique(movies[idx].VideoQualities, v)
			}
		}
		var hdrTags []string
		if json.Unmarshal([]byte(hdrTagsJS), &hdrTags) == nil {
			for _, t := range hdrTags {
				t = strings.TrimSpace(t)
				if t != "" {
					movies[idx].VideoQualities = appendUnique(movies[idx].VideoQualities, t)
				}
			}
		}

		for _, a := range []string{audioCodec, audioChannels} {
			a = strings.TrimSpace(a)
			if a != "" {
				movies[idx].AudioCodecs = appendUnique(movies[idx].AudioCodecs, a)
			}
		}
		var audioFormats []string
		if json.Unmarshal([]byte(audioFormatsJS), &audioFormats) == nil {
			for _, af := range audioFormats {
				af = strings.TrimSpace(af)
				if af != "" {
					movies[idx].AudioCodecs = appendUnique(movies[idx].AudioCodecs, af)
				}
			}
		}

		var audioLangs []string
		if json.Unmarshal([]byte(audioLangsJS), &audioLangs) == nil {
			for _, l := range audioLangs {
				l = strings.TrimSpace(l)
				if l != "" {
					movies[idx].AudioLanguages = appendUnique(movies[idx].AudioLanguages, l)
				}
			}
		}
	}
	if err := mfRows.Err(); err != nil {
		return nil, err
	}

	return movies, nil
}

func appendUnique(slice []string, val string) []string {
	for _, existing := range slice {
		if strings.EqualFold(existing, val) {
			return slice
		}
	}
	return append(slice, val)
}
