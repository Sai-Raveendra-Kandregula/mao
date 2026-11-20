import type { MovieTitle } from "../types/title";
import { TMDB_TOKEN } from "./key";

export async function getTitleDetails(title_id: string, countryCode: string = "IN") {
    const url = `https://api.themoviedb.org/3/movie/${title_id}?append_to_response=release_dates`;
    const options = {
        method: 'GET',
        headers: {
            accept: 'application/json',
            Authorization: 'Bearer ' + TMDB_TOKEN
        },
    };

    const data = await ((await fetch(url, options)).json() as Promise<MovieTitle>)

    const countryRelease = data.release_dates?.results?.find(
        (entry) => entry.iso_3166_1 === countryCode
    );

    // Find the first entry with a non-empty certification (prioritizing Theatrical = 3 if needed)
    const certEntry =
        countryRelease?.release_dates?.find((r) => r.type === 3 && r.certification) ||
        countryRelease?.release_dates?.find((r) => r.certification);

    return {
        ...data,
        release_date: certEntry?.release_date || data.release_date,
        certification: certEntry?.certification || 'NR'
    } as MovieTitle
}