import nano from 'nano';
import dotenv from 'dotenv';

dotenv.config({ 'quiet': true });

const couchUrl = process.env.COUCHDB_HOST;
const couchUser = process.env.COUCHDB_USER;
const couchPass = process.env.COUCHDB_PASS;
const defaultCouchUrl = 'http://couchdb:5984';

const withoutCredentials = (url: string) => {
  const parsedUrl = new URL(url);
  parsedUrl.username = '';
  parsedUrl.password = '';
  return parsedUrl.toString().replace(/\/$/, '');
};

// Session checks must reach CouchDB as the member, never with the gateway's admin credentials
const couchBaseUrl = withoutCredentials(couchUrl || defaultCouchUrl);

// A header rather than URL userinfo: nano 11 URI-decodes the URL's password, and one with a stray % stops the gateway from starting
const couchAdminHeaders: Record<string, string> = couchUser && couchPass ?
  { 'authorization': `Basic ${Buffer.from(`${couchUser}:${couchPass}`).toString('base64')}` } :
  {};

const db = nano({ 'url': couchBaseUrl, 'headers': couchAdminHeaders });
const chatDB = db.use('chat_history');
const resourceDB = db.use('resources');
const configurationDB = db.use('configurations');
const examsDB = db.use('exams');
const keysDB = db.use('keys');
const submissionsDB = db.use('submissions');
const teamsDB = db.use('teams');

export { chatDB, configurationDB, couchAdminHeaders, couchBaseUrl, examsDB, keysDB, resourceDB, submissionsDB, teamsDB };
