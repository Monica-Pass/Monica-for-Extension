import { expect, type Locator, type Page } from '@playwright/test';

/** Use the same visible More entry point as a pointer or touch user. */
export async function openItemMenu(scope: Page | Locator, title?: string): Promise<Locator> {
  const isPage = 'keyboard' in scope;
  const page = isPage ? scope as Page : (scope as Locator).page();
  const row = isPage
    ? (title ? page.locator('.item-card').filter({ has: page.getByText(title, { exact: true }) }) : page.locator('.item-card')).first()
    : scope as Locator;
  await row.locator('.item-card-more').click();
  const menu = page.locator('.vault-ctx-menu');
  await expect(menu).toBeVisible();
  return menu;
}

export async function chooseItemAction(scope: Page | Locator, action: string, title?: string): Promise<void> {
  const menu = await openItemMenu(scope, title);
  await menu.locator(`[data-context-action="${action}"]`).click();
  await expect(menu).toHaveCount(0);
}
