/** Energy 1 (chill) to 10 (peak) runs from deep blue through green and gold to hot pink. */
export const ENERGY_COLORS = [
  '#3a5cff',
  '#3d7bff',
  '#2ea3ff',
  '#18c8e8',
  '#1fe0a8',
  '#8cf04a',
  '#f5e13a',
  '#ffab2e',
  '#ff6a3d',
  '#ff2d6f'
]

export function energyColor(energy: number | null | undefined): string {
  if (!energy) return '#5b5b70'
  return ENERGY_COLORS[Math.max(1, Math.min(10, energy)) - 1]
}

/** CSS custom properties for an element tinted by energy. */
export function energyVars(energy: number | null | undefined): React.CSSProperties {
  return { ['--e' as string]: energyColor(energy) }
}

export const SPECTRUM = `linear-gradient(90deg, ${ENERGY_COLORS.join(', ')})`
