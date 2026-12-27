import type { ElectronApplication, Locator, Page } from "playwright-core";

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

export async function openSession(application: ElectronApplication): Promise<Page> {
  const page = await application.firstWindow();
  page.setDefaultTimeout(20_000);
  const savedConfigurations = page.getByRole("dialog", { name: "Saved configurations" });
  await savedConfigurations.waitFor();
  await savedConfigurations.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByRole("heading", { name: "Overview", exact: true }).waitFor();
  await page.locator('[aria-label="Sessions"]:visible').click();
  await page.getByRole("heading", { name: "Sessions", exact: true }).waitFor();
  await page.getByRole("button", { name: "Interact with m1-session", exact: true }).click();
  await page.getByRole("heading", { name: "m1-session", exact: true }).waitFor();
  return page;
}
