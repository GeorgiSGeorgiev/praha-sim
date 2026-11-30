// Display helpers for names from open data.

/**
 * Capitalise the first letter of a name shown as a heading or list item. OSM keeps Czech names in
 * running-text case ("svatý Mikuláš", "kostel sv. Jiljí"); a heading starts with a capital.
 */
export function capitalizeFirst(s: string): string {
  return s ? s.charAt(0).toLocaleUpperCase('cs') + s.slice(1) : s;
}
