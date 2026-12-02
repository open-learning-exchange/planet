/* eslint-disable no-console */
import { configurationDB } from '../config/couch.config';
import { HttpError } from '../middleware/errors';

export interface Configuration {
  code: string;
  parentCode: string;
  models: Record<string, string>;
  promptProfiles: { general_chat: string };
}

let snapshot: Configuration | undefined;
let reading: Promise<Configuration> | undefined;

const unavailable = () => new HttpError(503, 'The planet configuration could not be read');

const stringOrEmpty = (value: unknown): string => (typeof value === 'string' ? value : '');

const stringsOnly = (value: unknown): Record<string, string> => Object.entries(value && typeof value === 'object' ? value : {})
  .reduce((entries, [ key, entry ]) => (typeof entry === 'string' ? { ...entries, [key]: entry } : entries), {} as Record<string, string>);

// The document the client edits: first by _id, and _find skips design documents
const readDocument = async (): Promise<any> => {
  const { docs } = await configurationDB.find({ 'selector': { '_id': { '$gt': null } }, 'limit': 1 });
  return docs[0];
};

const toConfiguration = (doc: any): Configuration => ({
  'code': stringOrEmpty(doc.code),
  'parentCode': stringOrEmpty(doc.parentCode),
  'models': stringsOnly(doc.models),
  'promptProfiles': { 'general_chat': stringOrEmpty(doc.promptProfiles?.general_chat) }
});

const read = async (): Promise<Configuration> => {
  try {
    const doc = await readDocument();
    if (!doc) {
      return toConfiguration({});
    }
    snapshot = toConfiguration(doc);
    return snapshot;
  } catch (error) {
    console.error(`Error reading the planet configuration: ${error}`);
    throw unavailable();
  } finally {
    reading = undefined;
  }
};

// Read until the planet's configuration is found, then keep it until the gateway restarts or a reload replaces it
export const getConfiguration = async (): Promise<Configuration> => {
  if (snapshot) {
    return snapshot;
  }
  reading = reading || read();
  return reading;
};

const readCurrentDocument = () => readDocument().catch((error) => {
  console.error(`Error reading the planet configuration: ${error}`);
  throw unavailable();
});

// For writes stamped with the planet's code and parent, which a manager can change while the gateway runs
export const getCurrentConfiguration = async (): Promise<Configuration> => toConfiguration(await readCurrentDocument() || {});

// A fresh read rather than a shared one, which could have started before the save it follows
export const reloadConfiguration = async (): Promise<void> => {
  const doc = await readCurrentDocument();
  if (doc) {
    snapshot = toConfiguration(doc);
  }
};
