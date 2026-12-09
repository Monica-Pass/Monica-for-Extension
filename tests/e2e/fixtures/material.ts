import { expect, type Locator, type Page } from "@playwright/test";

/** M3E slots content into a native dialog in its shadow root. Scope interactions
 * to the host so Playwright can reach both slotted fields and internal actions. */
export function dialogContent(scope: Pick<Page, "getByRole" | "locator">, options?: Parameters<Page["getByRole"]>[1]) {
  const dialog = scope.getByRole("dialog", options);
  return scope.locator("m3e-dialog").filter({ has: dialog }).or(scope.locator('[role="dialog"]').and(dialog));
}

/** Read actual rendered geometry, rather than the display:contents host. */
export function dialogSurface(content: Locator) {
  return content.locator("dialog").or(content.and(content.page().locator(":not(m3e-dialog)")));
}

/** Check the drawn symbol's em square, without counting the font's unused descender space. */
export async function expectFixedMaterialSymbols(root: Locator): Promise<void> {
  const issues = await root.evaluate(async (container) => {
    await document.fonts.ready;
    return [...container.querySelectorAll("m3e-icon")].map((icon) => {
      const host = icon.getBoundingClientRect();
      if (!host.width || !host.height) return null;
      const glyph = icon.shadowRoot?.querySelector(".icon");
      const range = document.createRange();
      if (!glyph) return { name: icon.name, issue: "missing symbol" };
      range.selectNodeContents(glyph);
      const text = range.getBoundingClientRect();
      const em = parseFloat(getComputedStyle(glyph).fontSize);
      const dx = text.x + text.width / 2 - host.x - host.width / 2;
      const dy = text.y + text.height / 2 - host.y - host.height / 2;
      const fits = Math.abs(text.width - em) <= 1 && em <= Math.min(host.width, host.height) + 1;
      return em <= 24.1 && fits && Math.abs(dx) <= 1 && Math.abs(dy) <= 1
        ? null
        : { name: icon.name, em, advance: text.width, width: host.width, height: host.height, dx, dy };
    }).filter(Boolean);
  });
  expect(issues).toEqual([]);
}

/** Exercise the actual option panel, including its focus and input events. */
export async function chooseOption(control: Locator, choice: string | { label: string }) {
  if (await control.getAttribute('data-editor-type-trigger') !== null) {
    const container = control.locator('..');
    const options = container.locator('[data-editor-type-option]');
    const entries = await options.evaluateAll(nodes => nodes.map(node => ({
      value: node.getAttribute('data-editor-type-option'), label: node.getAttribute('aria-label')
    })));
    const option = entries.find(entry => typeof choice === 'string' ? entry.value === choice : entry.label === choice.label);
    expect(option, `Available editor types: ${entries.map(entry => entry.label).join(', ')}`).toBeDefined();
    await control.click();
    await container.getByRole('menuitem', { name: option!.label!, exact: true }).click();
    // Changing editor type can unmount both the old trigger and its menu.
    await expect(control.page().locator('.editor-type-menu:popover-open')).toHaveCount(0);
    return;
  }
  if (await control.evaluate(node => node.localName) === "select") {
    await control.selectOption(choice);
    return;
  }
  // Selecting a language changes the control's accessible name immediately.
  // Keep the same DOM control for the post-selection assertions.
  const id = await control.getAttribute("id");
  if (id) control = control.page().locator(`[id=${JSON.stringify(id)}]`);
  const options = await control.locator("m3e-option").evaluateAll(nodes => nodes.map(node => ({
    value: (node as HTMLElement & { value: string }).value,
    label: node.textContent?.replace(/\s+/g, " ").trim() || ""
  })));
  const option = options.find(option => typeof choice === "string" ? option.value === choice : option.label === choice.label);
  expect(option, `Available choices: ${options.map(option => option.label).join(", ")}`).toBeDefined();
  await control.click();
  const panelId = await control.getAttribute("aria-controls");
  expect(panelId).toBeTruthy();
  const panel = control.page().locator(`[id="${panelId}"]`);
  await panel.getByRole("option", { name: option!.label, exact: true }).click();
  await expect(control).toHaveJSProperty("value", option!.value);
  // The library collapses before destroying its animated option panel. Wait
  // for disposal so a subsequent click cannot land during the closing phase.
  await expect(panel).toHaveCount(0);
}

/** Header type menus replace the full-width creation form select. */
export function editorTypeControl(root: Page | Locator, label = '项目类型') {
  return root.getByRole('button', { name: new RegExp(`^${label}：`) })
    .or(root.getByRole('combobox', { name: label, exact: true }));
}

export async function editorTypeValues(control: Locator) {
  await expect(control).toBeVisible();
  return await control.getAttribute('data-editor-type-trigger') !== null
    ? control.locator('..').locator('[data-editor-type-option]').evaluateAll(nodes => nodes.map(node => node.getAttribute('data-editor-type-option')))
    : control.locator('m3e-option, option').evaluateAll(nodes => nodes.map(node => (node as HTMLOptionElement).value));
}

export async function expectEditorType(root: Page | Locator, value: string, label = '项目类型') {
  const control = editorTypeControl(root, label);
  await expect(control).toBeVisible();
  if (await control.getAttribute('data-editor-type-trigger') !== null) {
    await expect(control.locator('..').locator(`[data-editor-type-option=${JSON.stringify(value)}]`)).toHaveAttribute('aria-current', 'true');
  } else await expect(control).toHaveJSProperty('value', value);
}

export async function chooseEditorStorage(editor: Locator, label: string) {
  const trigger = editor.locator('[data-editor-storage-trigger]');
  if (await trigger.isVisible()) {
    await trigger.click();
    await editor.getByRole('menuitem', { name: label, exact: true }).click();
    await expect(editor.locator('.editor-storage-menu:popover-open')).toHaveCount(0);
  } else await chooseOption(editor.getByRole('combobox', { name: '保存到', exact: true }), { label });
}

/** Editors keep optional content (custom fields, notes, options…) in sections that
 * open their own dialog. Run `edit` inside the opened section, then return with Done. */
export async function openContentSection(page: Page, title: string, dialogTitle = title) {
  const entry = page.locator(`[data-content-section=${JSON.stringify(title)}] [data-content-open]`);
  if (await entry.isVisible()) await entry.click();
  else if (title === '项目图标') await page.locator('[data-editor-icon-trigger]').click();
  else if (title === '自定义字段' && await page.locator('#api-token-form').isVisible()) {
    await page.locator('#api-token-form').getByRole('button', { name: '添加内容', exact: true }).click();
  }
  else {
    await page.locator('.editor-add-content-btn').click();
    const picker = page.locator('.editor-content-picker-dialog');
    const section = dialogContent(page, { name: dialogTitle, exact: true }).last();
    await expect(picker.or(section)).toBeVisible();
    if (await picker.isVisible()) await picker.locator('.content-picker-item').filter({ has: page.getByText(title, { exact: true }) }).click();
  }
  // The section dialog is nested in the editor dialog, so it is the last match.
  const section = dialogContent(page, { name: dialogTitle, exact: true }).last();
  await expect(section).toBeVisible();
  return section;
}

export async function editContentSection(page: Page, title: string, edit: (section: Locator) => Promise<unknown>) {
  const section = await openContentSection(page, title);
  await edit(section);
  await section.getByRole("button", { name: "完成", exact: true }).click();
  await expect(section).toHaveCount(0);
}
