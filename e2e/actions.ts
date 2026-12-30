import { Locator, Page, expect } from '@playwright/test';

/** Types into a planet-markdown-textbox, whose editor has no label to find it by */
export const fillMarkdown = async (scope: Locator, text: string) => {
  await scope.locator('.CodeMirror').click();
  await scope.page().keyboard.insertText(text);
};

export const choose = async (page: Page, field: string, ...options: string[]) => {
  await page.getByRole('combobox', { name: field }).click();
  for (const option of options) {
    await page.getByRole('option', { name: option, exact: true }).click();
  }
};

/** Forms ignore a submit while they still ask CouchDB whether a name is taken */
export const waitForValid = (form: Locator) => expect(form).toHaveClass(/\bng-valid\b/);
