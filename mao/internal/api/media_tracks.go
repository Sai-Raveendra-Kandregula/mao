package api

import (
	"encoding/json"
	"fmt"
	"strconv"
	"strings"
	"time"

	"mao/internal/db"
	"mao/internal/mediainfo"
)

func toMediaFileItem(mf db.MediaFile) MediaFileItem {
	var createdAtStr, updatedAtStr *string
	cStr := mf.CreatedAt.UTC().Format(time.RFC3339)
	uStr := mf.UpdatedAt.UTC().Format(time.RFC3339)
	createdAtStr = &cStr
	updatedAtStr = &uStr

	videoTracks, audioTracks, subtitleTracks := extractTracksFromMediaFile(mf)
	chapters := extractChaptersFromMediaFile(mf)
	streamURL := fmt.Sprintf("/api/media/%d/stream", mf.ID)
	fileTags := mediainfo.DeriveVideoTags(mf)

	return MediaFileItem{
		Id:              mf.ID,
		LibraryId:       mf.LibraryID,
		FilePath:        mf.FilePath,
		FileName:        mf.FileName,
		FileSize:        int(mf.FileSize),
		Extension:       mf.Extension,
		ParsedTitle:     ptrOrNil(mf.ParsedTitle),
		ParsedYear:      mf.ParsedYear,
		MovieId:         mf.MovieID,
		MatchStatus:     MediaFileItemMatchStatus(mf.MatchStatus),
		VideoCodec:      videoTracks,
		VideoTracks:     &videoTracks,
		AudioCodec:      audioTracks,
		AudioTracks:     &audioTracks,
		SubtitleTracks:  &subtitleTracks,
		Subtitles:       &subtitleTracks,
		Chapters:        &chapters,
		StreamUrl:       &streamURL,
		Resolution:      ptrOrNil(mf.Resolution),
		ResolutionLabel: ptrOrNil(mf.ResolutionLabel),
		HdrFormat:       ptrOrNil(mf.HDRFormat),
		AudioChannels:   ptrOrNil(mf.AudioChannels),
		Tags:            &fileTags,
		DurationSeconds: ptrOrNilInt(mf.DurationSeconds),
		CreatedAt:       createdAtStr,
		UpdatedAt:       updatedAtStr,
	}
}

func extractChaptersFromMediaFile(mf db.MediaFile) []ChapterInfo {
	if mf.ChaptersJSON == "" {
		return nil
	}
	var raw []mediainfo.Chapter
	if err := json.Unmarshal([]byte(mf.ChaptersJSON), &raw); err != nil || len(raw) == 0 {
		return nil
	}
	chapters := make([]ChapterInfo, 0, len(raw))
	for _, ch := range raw {
		var thumbPtr *string
		if ch.ThumbnailURL != "" {
			t := ch.ThumbnailURL
			thumbPtr = &t
		}
		chapters = append(chapters, ChapterInfo{
			Index:        ch.Index,
			Title:        ch.Title,
			StartSeconds: float32(ch.StartSeconds),
			EndSeconds:   float32(ch.EndSeconds),
			ThumbnailUrl: thumbPtr,
		})
	}
	return chapters
}

func extractTracksFromMediaFile(mf db.MediaFile) ([]VideoTrackInfo, []AudioTrackInfo, []SubtitleTrackInfo) {
	videoTracks := make([]VideoTrackInfo, 0)
	audioTracks := make([]AudioTrackInfo, 0)
	subtitleTracks := make([]SubtitleTrackInfo, 0)

	if mf.MediaInfoJSON != "" {
		var raw mediainfo.RawMediaInfoOutput
		if err := json.Unmarshal([]byte(mf.MediaInfoJSON), &raw); err == nil {
			vIndex := 1
			aIndex := 1
			sIndex := 1
			for _, track := range raw.Media.Track {
				trackType, _ := track["@type"].(string)
				switch trackType {
				case "Video":
					id := vIndex
					if idStr, ok := track["ID"].(string); ok {
						if parsed, err := strconv.Atoi(idStr); err == nil {
							id = parsed
						}
					}
					vIndex++

					codec, _ := track["Format"].(string)
					var bitrate *int
					if brStr, ok := track["BitRate"].(string); ok {
						if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
							bitrate = &br
						}
					}
					if bitrate == nil {
						if brStr, ok := track["BitRate_Nominal"].(string); ok {
							if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
								bitrate = &br
							}
						}
					}

					var trackName *string
					if t, ok := track["Title"].(string); ok && t != "" {
						trackName = &t
					}

					var res *string
					w, _ := track["Width"].(string)
					h, _ := track["Height"].(string)
					if w != "" && h != "" {
						r := fmt.Sprintf("%sx%s", w, h)
						res = &r
					}

					var prof *string
					if p, ok := track["Format_Profile"].(string); ok && p != "" {
						prof = &p
					}

					var hdr *string
					if h, ok := track["HDR_Format"].(string); ok && h != "" {
						hdr = &h
					}

					videoTracks = append(videoTracks, VideoTrackInfo{
						Id:         id,
						Codec:      codec,
						Bitrate:    bitrate,
						TrackName:  trackName,
						Title:      trackName,
						Resolution: res,
						Profile:    prof,
						HdrFormat:  hdr,
					})

				case "Audio":
					id := aIndex
					if idStr, ok := track["ID"].(string); ok {
						if parsed, err := strconv.Atoi(idStr); err == nil {
							id = parsed
						}
					}
					aIndex++

					codec := mediainfo.ResolveAudioTrackCodec(track)
					if codec == "" {
						if comm, ok := track["Format_Commercial_IfAny"].(string); ok && comm != "" {
							codec = comm
						} else if fmtStr, ok := track["Format"].(string); ok {
							codec = fmtStr
						}
					}

					var bitrate *int
					if brStr, ok := track["BitRate"].(string); ok {
						if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
							bitrate = &br
						}
					}
					if bitrate == nil {
						if brStr, ok := track["BitRate_Nominal"].(string); ok {
							if br, err := strconv.Atoi(brStr); err == nil && br > 0 {
								bitrate = &br
							}
						}
					}

					var trackName *string
					if t, ok := track["Title"].(string); ok && t != "" {
						trackName = &t
					}

					var channels *string
					if ch, ok := track["Channels"].(string); ok {
						formatted := mediainfo.FormatChannels(ch)
						channels = &formatted
					}

					var lang *string
					if l := mediainfo.ExtractTrackLanguage(track); l != "" {
						lang = &l
					}

					audioTags := mediainfo.DeriveAudioTrackTags(track)
					audioTracks = append(audioTracks, AudioTrackInfo{
						Id:        id,
						Codec:     codec,
						Bitrate:   bitrate,
						TrackName: trackName,
						Title:     trackName,
						Channels:  channels,
						Language:  lang,
						Tags:      &audioTags,
					})

				case "Text", "Subtitle":
					id := sIndex
					if idStr, ok := track["ID"].(string); ok {
						if parsed, err := strconv.Atoi(idStr); err == nil {
							id = parsed
						}
					}
					sIndex++

					format, _ := track["Format"].(string)
					codec := format
					if comm, ok := track["Format_Commercial_IfAny"].(string); ok && comm != "" {
						codec = comm
					}
					if isUnsupportedSubtitleFormat(format, codec) {
						continue
					}

					var trackName *string
					if t, ok := track["Title"].(string); ok && t != "" {
						trackName = &t
					}

					var lang *string
					if l := mediainfo.ExtractTrackLanguage(track); l != "" {
						lang = &l
					}

					var isDefault *bool
					if defStr, ok := track["Default"].(string); ok {
						d := strings.EqualFold(defStr, "yes")
						isDefault = &d
					}

					titleLower := ""
					if trackName != nil {
						titleLower = strings.ToLower(*trackName)
					}

					var isForced *bool
					if fStr, ok := track["Forced"].(string); ok {
						f := strings.Contains(strings.ToLower(fStr), "yes")
						isForced = &f
					}
					if (isForced == nil || !*isForced) && strings.Contains(titleLower, "forced") {
						f := true
						isForced = &f
					}

					var isSDH *bool
					if strings.Contains(titleLower, "sdh") || strings.Contains(titleLower, "cc") {
						sdh := true
						isSDH = &sdh
					}

					subTags := mediainfo.DeriveSubtitleTrackTags(track)
					subtitleTracks = append(subtitleTracks, SubtitleTrackInfo{
						Id:        id,
						Format:    format,
						Codec:     &codec,
						TrackName: trackName,
						Title:     trackName,
						Language:  lang,
						IsDefault: isDefault,
						IsForced:  isForced,
						IsSdh:     isSDH,
						Tags:      &subTags,
					})
				}
			}
		}
	}

	// Fallback if no tracks parsed from JSON
	if len(videoTracks) == 0 && mf.VideoCodec != "" {
		videoTracks = append(videoTracks, VideoTrackInfo{
			Id:         1,
			Codec:      mf.VideoCodec,
			Resolution: ptrOrNil(mf.Resolution),
			HdrFormat:  ptrOrNil(mf.HDRFormat),
		})
	}
	if len(audioTracks) == 0 && mf.AudioCodec != "" {
		codecTag := mediainfo.ResolveCodecString(mf.AudioCodec)
		if codecTag == "" {
			codecTag = mf.AudioCodec
		}
		var fallbackTags []string
		if codecTag != "" {
			fallbackTags = append(fallbackTags, codecTag)
		}
		if mf.AudioChannels == "7.1" || mf.AudioChannels == "5.1" {
			fallbackTags = append(fallbackTags, mf.AudioChannels)
		}
		audioTracks = append(audioTracks, AudioTrackInfo{
			Id:       2,
			Codec:    codecTag,
			Channels: ptrOrNil(mf.AudioChannels),
			Tags:     &fallbackTags,
		})
	}

	return videoTracks, audioTracks, subtitleTracks
}
