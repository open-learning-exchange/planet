import { choose, fillMarkdown, waitForValid } from './actions';
import { expect, test } from './fixtures';
import { admin } from './stack';

test('a manager publishes a course with a test and a member passes it', async ({ newMember, openSession, unique }) => {
  const course = unique('Clean Water');
  const manager = await openSession(admin);
  await manager.goto('/courses/add');
  await manager.getByLabel('Course Title').fill(course);
  await fillMarkdown(manager.locator('#course-form'), 'Keeping water safe to drink');
  await choose(manager, 'Grade Level', 'Open');
  await choose(manager, 'Subject Level', 'Beginner');

  await manager.getByRole('button', { name: 'Add Step' }).click();
  await manager.getByLabel('Step title').fill('Boiling');
  await fillMarkdown(manager.locator('planet-courses-step'), 'Boil water before drinking it');
  await manager.getByRole('button', { name: 'Quiz learners' }).click();

  await manager.getByRole('button', { name: 'Add Question' }).click();
  await manager.getByRole('menuitem', { name: 'Multiple Choice - single answer' }).click();
  const question = manager.locator('planet-exam-question');
  await fillMarkdown(question, 'What makes water safe?');
  for (const [ index, choice ] of [ 'Freezing it', 'Boiling it' ].entries()) {
    await question.getByRole('button', { name: 'Add Choice' }).click();
    await question.getByLabel('Add Choice').nth(index).fill(choice);
  }
  await question.getByRole('checkbox').nth(1).check();
  await manager.getByRole('button', { name: 'Save & Return' }).click();
  await expect(manager.getByText('Test saved. Submit the course to publish it.')).toBeVisible();
  await waitForValid(manager.locator('#course-form'));
  await manager.getByRole('button', { name: 'Submit', exact: true }).click();
  await expect(manager.getByText(`Added course: ${course}`)).toBeVisible();

  const member = await openSession(await newMember());
  await member.goto('/courses');
  await member.getByRole('link', { name: course, exact: true }).click();
  await member.getByRole('button', { name: 'Join' }).click();
  await member.getByRole('button', { name: 'View Step' }).click();
  await expect(member.getByText('Boil water before drinking it')).toBeVisible();
  await expect(member.getByRole('button', { name: 'Finish' })).toBeDisabled();
  await member.getByRole('button', { name: 'Take Test' }).click();

  await member.getByRole('radio', { name: 'Freezing it' }).check();
  await member.getByRole('button', { name: 'Finish Test' }).click();
  await expect(member.getByText('Incorrect answer, please try again')).toBeVisible();
  await member.getByRole('radio', { name: 'Boiling it' }).check();
  await member.getByRole('button', { name: 'Finish Test' }).click();

  await member.getByRole('button', { name: 'Finish', exact: true }).click();
  const completed = member.locator('planet-courses-progress-bar .completed');
  await expect(completed).toHaveCount(1);
  // Read back from CouchDB rather than from what the app still holds in memory
  await member.reload();
  await expect(completed).toHaveCount(1);
});
