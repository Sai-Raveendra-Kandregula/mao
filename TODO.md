# Mao Feature TODO List

## 1. Collections Support
- [x] **Backend / DB**: Store TMDB collection metadata (`collections` table + `collection_id` on `movies`, sync collection info & parts during movie sync)
- [x] **OpenAPI & API**: Expose `collection` on `MovieDetail`, `GET /api/collections`, and `GET /api/collections/{id}`
- [x] **Title Preview (`-title.tsx`)**: Show the collection a title belongs to (with its movies)
- [x] **Home Page (`_home/index.tsx`)**: Show available collections section

---

## 2. Genres Section Redesign
- [x] **Home / Genres UI**: Replace genre pills with **genre cards** directly
- [x] **Inline Genre Section**: Selecting a genre card opens/renders the corresponding genre movie section as an overlay, like we do for collections

---

## 3. Replace Library Tab with Search Tab
- [ ] **Navigation (`__root.tsx`)**: Remove the **Library** tab and replace it with a **Search** tab
- [ ] **Backend Search**: Ensure search endpoint/query supports returning both **exact** and **similar** results
- [ ] **Search Page**: Build the Search view displaying exact matches and similar results (with spatial navigation)

---

## 4. Watch History & Recommendations Algorithm
- [x] **Database (`db.go`)**: Expand watch data into a proper `watch_history` table (tracking each watch event/session, timestamps, and watch count per profile/title)
- [x] **Recommendations Engine**: Build backend recommendation algorithm that suggests unwatched/new movies from the DB weighted by watched titles' genres and watch frequency, and also watch again recommendations.
- [x] **API & Home UI**: Expose `GET /api/movies/recommended` and display **Recommended for You** and **Watch Again** sections on Home

---

## 5. Dynamic Spotlight Carousel
- [ ] **Home Spotlight (`spotlight.tsx`)**: Upgrade from showing only the last added item to a **dynamic spotlight carousel** (auto-rotating / D-pad navigable across multiple featured titles)
