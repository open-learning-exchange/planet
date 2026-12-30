import { fillMarkdown, waitForValid } from './actions';
import { expect, test } from './fixtures';

test('a member creates a team and posts a message to it', async ({ newMember, openSession, unique }) => {
  const team = unique('Gardeners');
  const page = await openSession(await newMember());
  await page.goto('/teams');
  await page.getByRole('button').filter({ hasText: /^add$/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(team);
  await waitForValid(dialog.locator('form'));
  await dialog.getByRole('button', { name: 'Submit' }).click();
  await page.getByRole('button', { name: team, exact: true }).click();

  await page.getByRole('button', { name: 'New message' }).click();
  await fillMarkdown(dialog, 'We plant beans on Monday');
  await dialog.getByRole('button', { name: 'Submit' }).click();
  await expect(page.getByText('Message has been posted successfully')).toBeVisible();
  // Read back from CouchDB rather than from what the app still holds in memory
  await page.reload();
  await expect(page.locator('planet-news-list-item').getByText('We plant beans on Monday')).toBeVisible();
});
