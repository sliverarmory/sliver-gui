import type { ApplicationLanguage } from "../../../shared/application-settings-contracts";

/** A complete row of UI copy, in the order used by all feature catalogs. */
export type FeatureTranslationRow = readonly [string, string, string, string, string, string, string];

export const FEATURE_LANGUAGE_ORDER = ["en", "de", "es", "fr", "ja", "pt-BR", "uk"] as const satisfies readonly ApplicationLanguage[];

/** Keep long feature catalogs reviewable without repeating each key seven times. */
export function makeFeatureCatalog<Rows extends Record<string, FeatureTranslationRow>>(
  rows: Rows,
): Readonly<Record<ApplicationLanguage, Readonly<{ [Key in keyof Rows]: string }>>> {
  const catalogs = Object.fromEntries(FEATURE_LANGUAGE_ORDER.map((language, index) => [
    language,
    Object.freeze(Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))),
  ]));
  return Object.freeze(catalogs) as Record<ApplicationLanguage, { [Key in keyof Rows]: string }>;
}
