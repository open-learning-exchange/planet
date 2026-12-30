import { waitForValid } from './actions';
import { expect, test } from './fixtures';

test('a visitor becomes a member, logs out and signs in again', async ({ openSession, unique }) => {
  const name = unique('newcomer');
  const page = await openSession();
  await page.goto('/login/newmember');
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill('first-password');
  await page.getByLabel('Repeat Password').fill('first-password');
  await waitForValid(page.locator('.login-form'));
  await page.getByRole('button', { name: 'Become a member' }).click();
  await expect(page).toHaveURL(`/users/update/${name}`);

  await page.goto('/');
  await page.getByRole('button', { name: 'User Profile' }).click();
  await page.getByRole('menuitem', { name: 'Logout' }).click();
  await page.getByRole('button', { name: 'User Profile' }).click();
  await expect(page.getByRole('menuitem', { name: 'Login' })).toBeVisible();

  await page.goto('/login');
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill('first-password');
  await page.getByRole('button', { name: 'SIGN-IN' }).click();
  await expect(page).toHaveURL('/');
  await page.getByRole('button', { name: 'User Profile' }).click();
  await expect(page.getByRole('menuitem', { name: 'Logout' })).toBeVisible();
});

test('a wrong password is refused', async ({ newMember, openSession }) => {
  const { name } = await newMember();
  const page = await openSession();
  await page.goto('/login');
  await page.getByLabel('Username').fill(name);
  await page.getByLabel('Password', { exact: true }).fill('not-the-password');
  await page.getByRole('button', { name: 'SIGN-IN' }).click();
  await expect(page.getByText('Username and/or password do not match')).toBeVisible();
  await expect(page).toHaveURL('/login');
});

test('a members page asks a visitor to sign in', async ({ newMember, openSession }) => {
  const { name, password } = await newMember();
  const page = await openSession();
  await page.goto('/courses');
  const dialog = page.locator('#login-dialog');
  await dialog.getByLabel('Username').fill(name);
  await dialog.getByLabel('Password', { exact: true }).fill(password);
  await dialog.getByRole('button', { name: 'SIGN-IN' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL('/courses');
});
