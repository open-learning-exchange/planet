import { Injectable } from '@angular/core';
import { Observable, forkJoin, from, of } from 'rxjs';
import { map, switchMap } from 'rxjs/operators';

import { ChallengeTask, ChallengesService, PlanetChallenge } from '@shared/challenges/challenges.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { AttachmentInputState, ExistingAttachment } from '@shared/forms/file-upload.component';
import { withImageAttachment } from '@shared/utils';

const DB = 'challenges';

@Injectable({
  providedIn: 'root'
})
export class ChallengesManagerService {

  constructor(
    private couchService: CouchService,
    private challengesService: ChallengesService
  ) {}

  // The stored doc, not the normalized one, so a save writes back only what the manager set
  getChallenge(id: string): Observable<PlanetChallenge & { _attachments?: any }> {
    return this.couchService.get(`${DB}/${encodeURIComponent(id)}`);
  }

  save(challenge: PlanetChallenge, coverState: AttachmentInputState) {
    return from(withImageAttachment(challenge, 'coverFileName', coverState)).pipe(
      switchMap(doc => this.couchService.updateDocument(DB, doc))
    );
  }

  setEnabled(challenge: PlanetChallenge & { _attachments?: any }, enabled: boolean) {
    return this.couchService.updateDocument(DB, { ...challenge, enabled });
  }

  newTaskId() {
    return this.couchService.randomId().slice(0, 8);
  }

  existingCover(challenge: PlanetChallenge & { _attachments?: any }): ExistingAttachment[] {
    const attachment = challenge._attachments?.[challenge.coverFileName];
    return attachment ? [ {
      name: challenge.coverFileName,
      contentType: attachment.content_type,
      url: this.challengesService.coverImageUrl(challenge),
      size: attachment.length
    } ] : [];
  }

  // Course titles come from CoursesService; resources and teams are read here, as nothing else on the page loads them
  targetTitles(tasks: ChallengeTask[]): Observable<Record<string, string>> {
    const ids = (type: ChallengeTask['type']) => tasks.filter(task => task.type === type && task.targetId).map(task => task.targetId);
    const titles = (db: string, targetIds: string[], field: string) => targetIds.length ?
      this.couchService.findAll(db, findDocuments({ _id: { $in: targetIds } }, [ '_id', field ])).pipe(
        map((docs: any[]) => docs.map(doc => [ doc._id, doc[field] ]))
      ) :
      of([]);
    return forkJoin([ titles('resources', ids('resource_open'), 'title'), titles('teams', ids('team_join'), 'name') ]).pipe(
      map(([ resources, teams ]) => Object.fromEntries([ ...resources, ...teams ]))
    );
  }
}
