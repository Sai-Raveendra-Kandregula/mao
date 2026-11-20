package metadata

type MovieInfo struct {
	Title         string `json:"title"`
	Overview      string `json:"overview"`
	LogoPath      string `json:"logo_path"`
	BackdropPath  string `json:"backdrop_path"`
	Certification string `json:"certification"`
	ReleaseDate   string `json:"release_date"`
	Genres        string `json:"genres"`
}

type Cast struct {
	Adult              bool   `json:"adult"`
	Gender             int    `json:"gender"`
	Id                 int    `json:"id"`
	KnownForDepartment string `json:"known_for_department"`
	Name               string `json:"name"`
	OriginalName       string `json:"original_name"`
	Popularity         int    `json:"popularity"`
	ProfilePath        string `json:"profile_path"`
	CastId             int    `json:"cast_id"`
	Character          string `json:"character"`
	CreditId           string `json:"credit_id"`
	Order              int    `json:"order"`
}

type Crew struct {
	Adult              bool   `json:"adult"`
	Gender             int    `json:"gender"`
	Id                 int    `json:"id"`
	KnownForDepartment string `json:"known_for_department"`
	Name               string `json:"name"`
	OriginalName       string `json:"original_name"`
	Popularity         int    `json:"popularity"`
	ProfilePath        string `json:"profile_path"`
	CreditId           string `json:"credit_id"`
	Department         string `json:"department"`
	Job                string `json:"job"`
}

type TitleCreditsResponse struct {
	Id   int    `json:"id"`
	Cast []Cast `json:"cast"`
	Crew []Crew `json:"crew"`
}
