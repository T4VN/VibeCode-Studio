/** Lowercase letters, digits and dashes. Vietnamese letters keep their plain form instead of vanishing. */
export function toSlug(raw: string, maxLength = 48): string {
  return raw
    .trim()
    .toLowerCase()
    .replaceAll("đ", "d")
    .normalize("NFD")
    .replace(/\p{Mn}+/gu, "")
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, maxLength)
    .replace(/^-+|-+$/g, "");
}
