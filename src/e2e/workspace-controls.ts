import type { Locator, Page } from "playwright-core";

export async function openJobsPage(page: Page): Promise<void> {
  await page.locator('[aria-label="Jobs & listeners"]:visible').click();
  await page.getByRole("heading", { name: "Jobs & listeners", exact: true }).waitFor({ timeout: 30_000 });
}

export async function selectInstalledBof(page: Page, form: Locator, commandName: string): Promise<void> {
  await form.locator('[data-slot="autocomplete-trigger"]').click();
  const search = page.getByRole("searchbox", { name: "Search BOFs", exact: true });
  await search.fill(commandName);
  await page.getByRole("option", { name: new RegExp(commandName, "u") }).click();
}
