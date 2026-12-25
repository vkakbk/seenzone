type Spot = { title: string; season_number: number | null; episode_number: number | null };
/** "Harbour Nights, season 1 episode 2" */
export const placeName = (p: Spot) => (p.season_number === null ? p.title : `${p.title}, season ${p.season_number} episode ${p.episode_number}`);
