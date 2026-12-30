import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Not the development ports (3000, 5000, 2200), so a run never touches a developer's own Planet.
// The CouchDB and gateway ports are repeated in src/environments/environment.e2e.ts.
export const appUrl = 'http://localhost:3100';
export const couchPort = 2250;
export const couchUrl = `http://localhost:${couchPort}`;
export const gatewayPort = 5100;
export const gatewayUrl = `http://localhost:${gatewayPort}/api`;

export interface Member {
  name: string;
  password: string;
}

export const admin: Member = { name: 'admin', password: 'e2e-admin' };

const container = 'planet-e2e-couchdb';
// Same image as docker/planet.yml
const image = 'treehouses/couchdb:2.3.1';
const planet = { code: 'e2e', parentCode: 'nation' };

const couch = async (method: string, path: string, body?: unknown, user?: Member) => {
  const response = await fetch(`${couchUrl}/${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(user ? { Authorization: `Basic ${Buffer.from(`${user.name}:${user.password}`).toString('base64')}` } : {})
    },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  if (!response.ok) {
    throw new Error(`CouchDB ${method} ${path} answered ${response.status}: ${await response.text()}`);
  }
};

const waitFor = async (path: string) => {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await couch('GET', path);
      return;
    } catch {
      await new Promise(resolve => setTimeout(resolve, 500));
    }
  }
  throw new Error(`CouchDB did not answer for ${path}: see docker logs ${container}`);
};

// The setup script regenerates tracked files under scripts/design, so it runs from a copy
const runCouchSetup = () => {
  const copy = mkdtempSync(join(tmpdir(), 'planet-e2e-'));
  try {
    cpSync(join(__dirname, '../scripts'), copy, { recursive: true });
    execFileSync('bash', [ join(copy, 'couchdb-setup.sh'), '-p', String(couchPort) ], { stdio: 'pipe' });
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
};

const allowAppOrigin = async () => {
  const settings = {
    'httpd/enable_cors': 'true',
    'cors/origins': appUrl,
    'cors/credentials': 'true',
    'cors/methods': 'GET, PUT, POST, HEAD, DELETE',
    'cors/headers': 'accept, authorization, content-type, origin, referer'
  };
  for (const [ key, value ] of Object.entries(settings)) {
    await couch('PUT', `_node/nonode@nohost/_config/${key}`, value);
  }
};

const addUser = async ({ name, password }: Member, details: object, as?: Member) => {
  const id = `org.couchdb.user:${name}`;
  await couch('PUT', `_users/${id}`, {
    name, password, type: 'user', planetCode: planet.code, parentCode: planet.parentCode, joinDate: Date.now(),
    firstName: name, lastName: 'Tester', ...details
  }, as);
  await couch('PUT', `shelf/${id}`, {}, as);
};

export const stopCouch = () => {
  execFileSync('docker', [ 'rm', '--force', '--volumes', container ], { stdio: 'pipe' });
};

export const startCouch = async () => {
  stopCouch();
  execFileSync('docker', [ 'run', '--detach', '--name', container, '--publish', `127.0.0.1:${couchPort}:5984`, image ], { stdio: 'pipe' });
  await waitFor('_up');
  // Seconds after _users appears CouchDB writes its own _auth over whatever is there, so the setup script has to come after that
  await couch('PUT', '_users');
  await waitFor('_users/_design/_auth');
  // The setup script names the per-member databases after the code in this document, so it comes first
  await couch('PUT', 'configurations');
  await couch('POST', 'configurations', {
    ...planet,
    name: 'E2E',
    planetType: 'community',
    adminName: `${admin.name}@${planet.code}`,
    localDomain: `localhost:${couchPort}`,
    parentDomain: 'nation.invalid/db',
    preferredLang: 'English',
    registrationRequest: 'accepted',
    autoAccept: true,
    alwaysOnline: false,
    betaEnabled: 'off',
    streaming: false
  });
  runCouchSetup();
  await allowAppOrigin();
  // What autoAccept sets when a planet is configured: visitors may register as learners
  await couch('PUT', '_users/_security', { admins: { roles: [ 'openlearner' ] } });
  await addUser(admin, { roles: [], isUserAdmin: true });
  // Last: this ends CouchDB's admin party
  await couch('PUT', `_node/nonode@nohost/_config/admins/${admin.name}`, admin.password);
};

export const addMember = async (name: string): Promise<Member> => {
  const member = { name, password: `${name}-password` };
  await addUser(member, { roles: [ 'learner' ], isUserAdmin: false }, admin);
  return member;
};
