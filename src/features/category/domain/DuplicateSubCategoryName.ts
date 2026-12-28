/** A category already has another subcategory of the name. */
export class DuplicateSubCategoryName extends Error {
  override readonly name = 'DuplicateSubCategoryName'
}
