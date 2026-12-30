import { choose, fillMarkdown, waitForValid } from './actions';
import { expect, test } from './fixtures';

test('a member uploads a file and another member reads it', async ({ newMember, openSession, unique }) => {
  const title = unique('Hand Washing');
  const content = 'Wash your hands with soap for twenty seconds.';
  const author = await openSession(await newMember());
  await author.goto('/resources/add');
  await author.getByRole('textbox', { name: 'Title' }).fill(title);
  await fillMarkdown(author.locator('#resource-form'), 'How to wash your hands');
  await author.getByRole('button', { name: 'File Drag & drop supported' }).click();
  await author.locator('#resource-form input[type=file]').last().setInputFiles({
    name: 'hands.txt', mimeType: 'text/plain', buffer: Buffer.from(content)
  });
  await author.getByRole('button', { name: 'Classification' }).click();
  await choose(author, 'Subject(s)', 'Health and Medicine');
  await author.keyboard.press('Escape');
  await choose(author, 'Level(s)', 'Lower Primary');
  await author.keyboard.press('Escape');
  await waitForValid(author.locator('#resource-form'));
  await author.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(author).toHaveURL('/resources');

  const reader = await openSession(await newMember());
  await reader.goto('/resources');
  await reader.getByRole('link', { name: title, exact: true }).click();
  const link = reader.getByRole('link', { name: 'Open in new tab' });
  // The page shows the link a moment before it knows the address
  await expect(link).toHaveAttribute('href', /hands\.txt$/);
  const response = await reader.request.get(await link.getAttribute('href') ?? '');
  expect(await response.text()).toBe(content);
});
