export type ClubStadium = { name: string; image: string }

export function apiFootballStadium(stadium?: ClubStadium | null): ClubStadium | undefined {
  if (typeof stadium?.name === 'string' && stadium.name.trim() &&
      typeof stadium.image === 'string' && /^https:\/\/media\.api-sports\.io\/football\/venues\/\d+\.(?:png|jpe?g|webp)$/.test(stadium.image)) {
    return { name: stadium.name.trim(), image: stadium.image }
  }
}
