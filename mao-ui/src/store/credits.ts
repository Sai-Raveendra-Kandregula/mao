import type { TitleCreditsResponse } from "../types/title-credits";
import { TMDB_TOKEN } from "./key";

export async function getTitleCredits(title_id: string) {
    const url = `https://api.themoviedb.org/3/movie/${title_id}/credits`;
    const options = {
        method: 'GET',
        headers: {
            accept: 'application/json',
            Authorization: 'Bearer ' + TMDB_TOKEN
        },
    };

    return (await fetch(url, options)).json() as Promise<TitleCreditsResponse>
}