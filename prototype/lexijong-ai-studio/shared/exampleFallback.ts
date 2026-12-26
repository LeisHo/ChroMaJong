/**
 * Leis, 12-26 9:25 AM EST ("for now"): in COLOR EXPANDED and its copy, a hand type with at least one known hand of its own shows only such hands (even if there is just one). A type with
 * none shows hands that fit it but are paid as a higher-scoring type, labelled "(will be scored as ...)". As soon as a proper hand exists those hands drop out of view (to the archive).
 * Everything that shows or builds examples asks this one switch. To switch the whole rule off: `on: false` (every deck then follows the ordinary rule: a hand that a higher type takes is never an example).
 * The decks are told apart by their type ids (the original ends in "_ex", Leis's copy in "_cx").
 */
export const EXAMPLE_FALLBACK = {
  on: true,
  appliesTo: (typeId: string): boolean => /_(ex|cx)$/.test(typeId),
};
export const fallbackFor = (typeId: string | undefined): boolean => EXAMPLE_FALLBACK.on && !!typeId && EXAMPLE_FALLBACK.appliesTo(typeId);
