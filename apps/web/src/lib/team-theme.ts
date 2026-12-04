export const teamAccents = {
  red: { light: '#a61d31', dark: '#ffc4c9', solid: '#c8102e', darkSolid: '#f17883', surface: '#aa5a6c' },
  claret: { light: '#731b44', dark: '#f3bfd7', solid: '#88234e', darkSolid: '#db82ac', surface: '#9d5c80' },
  purple: { light: '#63329a', dark: '#d5aff7', solid: '#773abb' },
  navy: { light: '#183c71', dark: '#a8c8ff', solid: '#253e75' },
  blue: { light: '#1854a1', dark: '#a5c9ff', solid: '#2466ba' },
  sky: { light: '#146282', dark: '#b9e8ff', solid: '#6cabdd', darkSolid: '#8ed3fa', surface: '#57b5ee' },
  green: { light: '#226844', dark: '#8cdea9', solid: '#248052' },
  amber: { light: '#805100', dark: '#ffce6d', solid: '#ffcd00' },
  orange: { light: '#913c0a', dark: '#ffbd8c', solid: '#f18643' },
  neutral: { light: '#344154', dark: '#d3deed', solid: '#525d6f' },
} as const

const colorNames = [
  [/\b(claret|maroon|burgundy|wine)\b/i, 'claret'],
  [/\b(purple|violet)\b/i, 'purple'],
  [/\b(navy|dark blue|midnight)\b/i, 'navy'],
  [/\b(sky blue|light blue|pale blue|celeste|cyan)\b/i, 'sky'],
  [/\b(red|scarlet|crimson)\b/i, 'red'],
  [/\b(blue|azure)\b/i, 'blue'],
  [/\b(green|emerald)\b/i, 'green'],
  [/\b(yellow|gold|amber)\b/i, 'amber'],
  [/\b(orange|tangerine)\b/i, 'orange'],
] as const

export type ClubStadium = { name: string; image: string }

export type TeamTheme = {
  name: string
  accent: keyof typeof teamAccents
  teamId?: string
  crest?: string
  stadium?: ClubStadium
}

export function apiFootballStadium(stadium?: ClubStadium | null): ClubStadium | undefined {
  if (typeof stadium?.name === 'string' && stadium.name.trim() &&
      typeof stadium.image === 'string' && /^https:\/\/media\.api-sports\.io\/football\/venues\/\d+\.(?:png|jpe?g|webp)$/.test(stadium.image)) {
    return { name: stadium.name.trim(), image: stadium.image }
  }
}

export function clubColorInk(hex: string) {
  const luminance = [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const srgb = parseInt(hex.slice(index * 2 + 1, index * 2 + 3), 16) / 255
    return sum + weight * (srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4)
  }, 0)
  return luminance >= 0.179 ? '#000000' : '#ffffff'
}

export function pickTeamAccent(colors?: string | null): TeamTheme['accent'] | null {
  if (!colors) return null
  const firstClubColor = colors.split(/\/|,|\s+and\s+|\s*&\s*/i)
    .map((value) => colorNames.find(([pattern]) => pattern.test(value))?.[1])
    .find((key) => key !== undefined)
  if (firstClubColor) return firstClubColor
  return /\b(black|white|grey|gray)\b/i.test(colors) ? 'neutral' : null
}
