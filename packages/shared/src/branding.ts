/**
 * Branding constants for lomi-study.
 *
 * The platform is a personal project of Nebiyu Biniyam Solomon. Nothing in
 * this file claims any official status for Addis Ababa Science and Technology
 * University (AASTU); see OFFICIAL_DRAFT in constants.ts.
 */

export const PRODUCT_NAME = "lomi-study";

export const AUTHOR = "Nebiyu Biniyam Solomon";

export const YEAR = 2026;

export const FOOTER_TEXT = "Created and maintained by Nebiyu Biniyam Solomon";

export interface Credit {
  text: string;
}

/**
 * Credits shown in the application footer / about page, in display order.
 * The first entry records the origin of the certificate generator module:
 * the single-file prototype it was ported from.
 */
export const CREDITS: readonly Credit[] = [
  { text: "Certificate generator module originally prototyped by Adonay Solomon." },
  { text: "lomi-study platform designed and built by Nebiyu Biniyam Solomon." },
  {
    text: "Built for the Freshman Welcoming Program at Addis Ababa Science and Technology University (AASTU).",
  },
];
