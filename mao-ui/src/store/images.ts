import { TMDB_TOKEN } from "./key";

type ImageItem = {
    "aspect_ratio": string,
    "height": string,
    "iso_3166_1": string | null,
    "iso_639_1": string | null,
    "file_path": string,
    "vote_average": number
    "vote_count": number
    "width": number
}

export async function getTitleImages(title_id: string, language?: string) {
    const url = `https://api.themoviedb.org/3/movie/${title_id}/images` + (language ? `?language=${language}` : "");
    const options = {
        method: 'GET',
        headers: {
            accept: 'application/json',
            Authorization: 'Bearer ' + TMDB_TOKEN
        },
    };

    return (await fetch(url, options)).json() as Promise<{
        id: number
        backdrops: Array<ImageItem>
        logos: Array<ImageItem>
        posters: Array<ImageItem>
    }>
}