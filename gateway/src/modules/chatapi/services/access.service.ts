import { teamsDB } from '../../../config/couch.config';
import { SessionInfo } from '../../../middleware/auth';
import { getConfiguration } from '../../../services/config.service';
import { DbDoc } from '../models/db-doc.model';
import { isPlainDocId, isUserConversationOwner } from '../utils/db.utils';

async function membershipSelector(session: SessionInfo) {
  const { code } = await getConfiguration();
  // Both membership shapes `getTeamsByUser` accepts
  return { 'docType': 'membership', '$or': [
    { 'userId': `org.couchdb.user:${session.name}`, 'userPlanetCode': code },
    { 'userId': `org.couchdb.user:${session.name}@${code}` }
  ] };
}

export async function memberTeamIds(session: SessionInfo): Promise<Set<string>> {
  const { docs } = await teamsDB.find({ 'selector': await membershipSelector(session), 'fields': [ 'teamId' ], 'limit': 1000 });
  return new Set(docs.map((doc: any) => doc.teamId));
}

export async function isTeamMember(teamId: string, session: SessionInfo): Promise<boolean> {
  if (!isPlainDocId(teamId)) {
    return false;
  }
  const { docs } = await teamsDB.find({
    'selector': { ...await membershipSelector(session), teamId }, 'fields': [ '_id' ], 'limit': 1
  });
  return docs.length > 0;
}

export const canUseConversation = async (doc: DbDoc, session: SessionInfo): Promise<boolean> =>
  doc.teamId ? isTeamMember(doc.teamId, session) : isUserConversationOwner(doc, session);
