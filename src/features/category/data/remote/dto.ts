/** `GET /categories` (`docs/api-contract.md` §4.1). */
export interface CategoryDto {
  id: string
  name: string
  /** A temporary URL; empty or null when there is no picture. */
  icon: string | null
  transaction_types: { id: string | null; name: string | null }
}

/** `/categories/{categoryId}` (§4.9), listed, made or renamed. Only the fields the app reads. */
export interface SubCategoryDto {
  id: string
  name: string
  /** The id of the family it is shared with. A new personal one's answer leaves it out. */
  families?: string | null
}
