import { Injectable } from '@angular/core';
import { Subject, of, throwError } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';
import { StateService } from '@shared/state.service';
import { UserService } from '@shared/auth/user.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { avatarCopyId } from '@shared/ui/avatar.component';
import { findDocuments } from '@shared/database/mango-queries';
import { dedupeObjectArray, planetAndParentId } from '@shared/utils';


@Injectable({
  providedIn: 'root'
})
export class NewsService {

  dbName = 'news';
  newsUpdated$ = new Subject<any[]>();
  currentOptions: { selectors: any, viewId: string } = { selectors: {}, viewId: '' };

  constructor(
    private couchService: CouchService,
    private stateService: StateService,
    private userService: UserService,
    private planetMessageService: PlanetMessageService
  ) {}

  requestNews({ selectors, viewId } = this.currentOptions) {
    this.currentOptions = { selectors, viewId };
    return this.couchService.findAll(this.dbName, findDocuments(selectors, 0, [ { time: 'desc' } ])).pipe(
      switchMap((newsItems: any[]) =>
        this.couchService.findAttachmentsByIds(this.collectAttachmentIds(newsItems)).pipe(
          map((attachments: any[]) => ({
            newsItems,
            avatarMap: new Map<string, any>(attachments.map((attachment: any) => [ attachment._id, attachment ]))
          }))
        )
      )
    ).subscribe(({ newsItems, avatarMap }) => {
      this.newsUpdated$.next(this.withoutEmptyPlaceholders(newsItems).map((item: any) => (
        {
          doc: item,
          sharedDate: this.findShareDate(item, viewId),
          avatarAttachment: this.findAvatarAttachment(item.user, avatarMap),
          _id: item._id
        }
      )));
    });
  }

  // repeats so a placeholder whose only replies are emptied placeholders goes too
  private withoutEmptyPlaceholders(newsItems: any[]) {
    let items = newsItems;
    let previousLength;
    do {
      previousLength = items.length;
      const repliedToIds = new Set(items.map(item => item.replyTo));
      items = items.filter(item => !item.deletedDate || repliedToIds.has(item._id));
    } while (items.length < previousLength);
    return items;
  }

  findAvatarAttachment(user: any, attachments: Map<string, any>) {
    return attachments.get(avatarCopyId(user._id, user.planetCode))?._attachments?.img || user._attachments?.img;
  }

  findShareDate(item, viewId) {
    return ((item.viewIn || []).find(view => view._id === viewId) || {}).sharedDate;
  }

  private collectAttachmentIds(newsItems: any[]): string[] {
    const ids = new Set<string>();
    newsItems.forEach((item: any) => {
      const user = item?.user;
      if (user && user._id && user.planetCode) {
        ids.add(avatarCopyId(user._id, user.planetCode));
      }
    });
    return Array.from(ids);
  }

  postNews(post, successMessage = $localize`Thank you for submitting your message`, isMessageEdit = true) {
    const { configuration } = this.stateService;
    const message = typeof post.message === 'string' ? post.message : post.message.text;
    const images = this.createImagesArray(post, message);
    const newPost = {
      docType: 'message',
      time: this.couchService.datePlaceholder,
      createdOn: configuration.code,
      parentCode: configuration.parentCode,
      user: this.userService.get(),
      ...post,
      message,
      images,
      updatedDate: isMessageEdit ? this.couchService.datePlaceholder : post.updatedDate,
      viewIn: post.viewIn || []
    };
    return this.couchService.updateDocument(this.dbName, newPost).pipe(map(() => {
      this.planetMessageService.showMessage(successMessage);
      this.requestNews();
    }));
  }

  // emits whether the voice stays in this view as a placeholder
  deleteNews(post, viewId, deleteFromAllViews = false) {
    const viewIn = deleteFromAllViews ? [] : post.viewIn.filter(view => view._id !== viewId);
    if (viewIn.length > 0) {
      return this.postNews({ ...post, viewIn }, $localize`Message deleted`).pipe(map(() => false));
    }
    // asks CouchDB, not the feed: the feed isn't live, so it can miss a reply posted since it loaded
    return this.couchService.post(`${this.dbName}/_find`, findDocuments({ replyTo: post._id }, [ '_id' ], 0, 1)).pipe(
      switchMap(({ docs }) => {
        const hasReplies = docs.length > 0;
        // keeps user for older planets, whose voice cards break the whole feed without user.name,
        // and the sync selector's fields so a deletion still replicates
        const { message, images, labels, reactions, chat, news, _attachments, ...placeholder } = post;
        const deletedDate = this.couchService.datePlaceholder;
        const deletedDoc = hasReplies ? { ...placeholder, message: '', deletedDate } : { ...placeholder, message: '', _deleted: true };
        return this.postNews(deletedDoc, $localize`Message deleted`, false).pipe(map(() => hasReplies));
      })
    );
  }

  createImagesArray(post, message) {
    return dedupeObjectArray([
      ...(post.images || []),
      ...(post.message.images || [])
    ].filter(image => message.indexOf(image.resourceId) > -1), [ 'resourceId' ]);
  }

  shareNews(news, planets?: any[], successMessage = $localize`Message has been successfully shared`) {
    const viewInObject = (planet) => (
      { _id: planetAndParentId(planet), section: 'community', sharedDate: this.couchService.datePlaceholder }
    );
    const existingPlanetIds = (news.viewIn || []).map(view => view._id);
    const newPlanets = planets ? planets
      .filter(planet => !existingPlanetIds.includes(planetAndParentId(planet)))
      .map(planet => viewInObject(planet)) : [ viewInObject(this.stateService.configuration) ];
    if (newPlanets.length === 0) {
      return of(undefined);
    }
    return this.postNews(
      {
        ...news,
        messageType: 'sync',
        viewIn: [
          ...(news.viewIn || []),
          ...newPlanets
        ]
      },
      successMessage,
      false
    );
  }

  postSharedWithCommunity(post) {
    return post && post.doc && (post.doc.viewIn || []).some(({ _id }) => _id === planetAndParentId(this.stateService.configuration));
  }

  saveReaction(newsDoc: any) {
    return this.couchService.updateDocument(this.dbName, newsDoc).pipe(
      tap(() => this.requestNews()),
      catchError((error) => {
        if (error?.status === 409) {
          this.requestNews();
        }
        this.planetMessageService.showAlert($localize`There was a problem saving your reaction.`);
        return throwError(error);
      })
    );
  }
}
