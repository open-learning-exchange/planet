import { BrowserContext, Page, expect, test as base } from '@playwright/test';

import { Member, addMember, couchUrl } from './stack';

interface Fixtures {
  /** Tests share one database, and a retry finds what the failed attempt left in it */
  unique: (label: string) => string;
  /** Creates a member no other test uses */
  newMember: () => Promise<Member>;
  /** Opens a separate browser session, signed in when given a member */
  openSession: (member?: Member) => Promise<Page>;
}

const isLocal = ({ protocol, hostname }: URL) => !protocol.startsWith('http') || hostname === 'localhost';

let labels = 0;

export const test = base.extend<Fixtures>({
  unique: async ({}, use, { workerIndex }) => {
    await use(label => `${label}-${workerIndex}-${++labels}`);
  },
  newMember: async ({ unique }, use) => {
    await use(() => addMember(unique('member')));
  },
  openSession: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];
    const pageErrors: Error[] = [];
    await use(async (member) => {
      const context = await browser.newContext();
      contexts.push(context);
      // An offline community: nothing may leave this machine
      await context.route(url => !isLocal(url), route => route.abort());
      if (member) {
        const session = await context.request.post(`${couchUrl}/_session`, { data: member });
        expect(session.ok()).toBe(true);
      }
      const page = await context.newPage();
      page.on('pageerror', error => pageErrors.push(error));
      return page;
    });
    await Promise.all(contexts.map(context => context.close()));
    expect(pageErrors, 'uncaught errors in the page').toEqual([]);
  }
});

export { expect };
