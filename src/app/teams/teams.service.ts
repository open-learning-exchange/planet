import { Injectable } from '@angular/core';

import { of, empty, forkJoin, throwError, from } from 'rxjs';
import { switchMap, map, take, catchError, finalize } from 'rxjs/operators';

import { UserService } from '@shared/auth/user.service';
import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';
import { DialogsFormService, DialogField } from '@shared/dialogs/dialogs-form.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { AttachmentInputState, ExistingAttachment } from '@shared/forms/file-upload.component';
import { StateService } from '@shared/state.service';
import { avatarCopyId } from '@shared/ui/avatar.component';
import { coverUrl } from '@shared/ui/cover';
import {
  fullName, planetAndParentId, truncateText, withImageAttachment, attachmentStubs, UNPROCESSABLE_IMAGE_ERROR
} from '@shared/utils';

import { UsersService } from '../users/users.service';
import { CustomValidators } from '../validators/custom-validators';
import { ValidatorService } from '../validators/validator.service';
import { memberCompare } from './teams.utils';

export interface TransactionDoc {
  _id?: string;
  _rev?: string;
  docType: 'transaction';
  teamId: string;
  teamType: string;
  teamPlanetCode: string;
  type: 'credit' | 'debit';
  amount: number;
  date: number;
  description: string;
  status?: string;
  receiptImages?: any;
  _attachments?: any;
}

const nameField = {
  type: 'textbox',
  name: 'name',
  placeholder: $localize`Name`,
  required: true
};
const descriptionField = {
  type: 'markdown',
  name: 'description',
  placeholder: $localize`What is your team\'s plan?`,
  required: false
};
const enterpriseDescField = [
  {
    type: 'markdown',
    name: 'description',
    placeholder: $localize`What is your enterprise\'s Mission?`,
    required: false
  }, {
    type: 'markdown',
    name: 'services',
    placeholder: $localize`What are the Services your enterprise provides?`,
    required: false
  }, {
    type: 'markdown',
    name: 'rules',
    placeholder: $localize`What are the Rules of your enterprise?`,
    required: false
  }
];
const publicField = {
  type: 'toggle',
  name: 'public',
  label: $localize`Public`
};

@Injectable({
  providedIn: 'root'
})
export class TeamsService {

  dbName = 'teams';

  constructor(
    private couchService: CouchService,
    private dialogsFormService: DialogsFormService,
    private dialogsLoadingService: DialogsLoadingService,
    private userService: UserService,
    private usersService: UsersService,
    private stateService: StateService,
    private validatorService: ValidatorService
  ) {}

  addTeamDialog(userId: string, type: 'team' | 'enterprise' | 'services', team: any = {}) {
    const configuration = this.stateService.configuration;
    const key = `${team._id ? 'update' : 'create'}-${type === 'enterprise' ? 'enterprise' : 'team'}`;
    const title = {
      'create-team': $localize`:@@create-team:Create Team`,
      'update-team': $localize`:@@update-team:Update Team`,
      'create-enterprise': $localize`:@@create-enterprise:Create Enterprise`,
      'update-enterprise': $localize`:@@update-enterprise:Update Enterprise`
    }[key];
    const nameControl = type !== 'services' ? { name:
      [
        team.name || '', CustomValidators.required,
        ac => this.validatorService.isUnique$(
          this.dbName, 'name', ac, { selectors: { _id: { $ne: team._id || '' }, status: 'active', type } }
        )
      ]
    } : {};
    const formGroup = {
      ...nameControl,
      coverImage: [ { retained: this.existingCoverAttachments(team), removed: [], added: [] } ],
      description: team.description || '',
      services: team.services || '',
      rules: team.rules || '',
      requests: [ team.requests || [] ],
      teamType: [ { value: team.teamType || 'local', disabled: team._id !== undefined } ],
      public: [ team.public || false ]
    };
    return this.dialogsFormService.confirm(title, this.addTeamFields(configuration, type, team), formGroup, true, true)
      .pipe(
        switchMap((response: any) => {
          if (response === undefined) {
            return empty();
          }
          const { coverImage, ...changes } = response;
          this.dialogsLoadingService.start();
          return this.saveTeamWithCover({
            limit: 12, status: 'active', createdDate: this.couchService.datePlaceholder, teamPlanetCode: configuration.code,
            parentCode: configuration.parentCode, createdBy: userId, ...team, ...changes, type
          }, coverImage).pipe(
            switchMap((savedTeam) => !team._id ?
              this.toggleTeamMembership(savedTeam, false, { userId, userPlanetCode: configuration.code, isLeader: true }) :
              of(savedTeam)
            ),
            finalize(() => this.dialogsLoadingService.stop())
          );
        })
      );
  }

  addTeamFields(configuration, type, team: any = {}) {
    const typeField: DialogField = {
      type: 'selectbox',
      name: 'teamType',
      placeholder: $localize`Team Type`,
      options: [
        {
          value: 'sync',
          name: configuration.planetType === 'community' ? $localize`Connect with nation` : $localize`Connect with earth`
        },
        { value: 'local', name: $localize`Local team` }
      ]
    };
    const coverField: DialogField = {
      type: 'file-upload',
      name: 'coverImage',
      placeholder: $localize`Cover image`,
      fileUpload: {
        accept: 'image/*',
        existingAttachments: this.existingCoverAttachments(team),
        hint: $localize`Recommended: a square image. Covers are cropped to fit.`,
        imagePreview: true,
        maxFiles: 1,
        multiple: false,
        typePills: [ 'IMG' ]
      }
    };
    return [
      type === 'services' ? [] : nameField,
      type === 'enterprise' ? enterpriseDescField : descriptionField,
      type === 'services' ? [] : coverField,
      type === 'team' ? typeField : [],
      publicField
    ].flat();
  }

  existingCoverAttachments(team: any): ExistingAttachment[] {
    const fileName = team?.coverFileName;
    const attachment = team?._attachments?.[fileName];
    return fileName && attachment ? [ {
      name: fileName,
      contentType: attachment.content_type,
      url: this.coverImageUrl(team),
      size: attachment.length
    } ] : [];
  }

  coverImageUrl(team: any): string {
    return coverUrl(this.dbName, team);
  }

  saveTeamWithCover(team: any, coverState: AttachmentInputState) {
    return from(withImageAttachment(team, 'coverFileName', coverState)).pipe(
      switchMap(teamDoc => this.updateTeam(teamDoc)),
      map(savedTeam => ({ ...savedTeam, _attachments: attachmentStubs(savedTeam._attachments) }))
    );
  }

  saveErrorMessage(err: any): string {
    return err?.message === UNPROCESSABLE_IMAGE_ERROR ?
      $localize`Cover image could not be processed. Please choose a JPEG or PNG image.` :
      $localize`There was a problem saving your changes.`;
  }

  updateTeam(team: any) {
    return this.couchService.updateDocument(this.dbName, team).pipe(switchMap((res: any) => of({ ...team, _rev: res.rev, _id: res.id })));
  }

  updateTransaction(transaction: TransactionDoc) {
    return this.couchService.updateDocumentGateway('/currency/transaction', transaction);
  }

  requestToJoinTeam(team, user) {
    const memberInfo = { userId: user._id, userPlanetCode: this.stateService.configuration.code };
    return this.couchService.post(`${this.dbName}/_find`, findDocuments(this.requestSelector(team, memberInfo), [ '_id' ], 0, 1)).pipe(
      switchMap(({ docs }: any) => docs.length > 0 ? of(false) : this.couchService.updateDocument(this.dbName, {
        createdDate: this.couchService.datePlaceholder,
        ...this.membershipProps(team, memberInfo, 'request')
      }).pipe(
        switchMap(() => team.teamType === 'sync' ? this.userService.addImageForReplication(true, [ user ]) : of({})),
        map(() => true)
      ))
    );
  }

  removeFromRequests(team, memberInfo) {
    return this.couchService.findAll(this.dbName, findDocuments(this.requestSelector(team, memberInfo))).pipe(
      switchMap((docs: any[]) => this.couchService.bulkDocs(this.dbName, docs.map(doc => ({ ...doc, _deleted: true }))))
    );
  }

  // teamId already names the team, and editing an enterprise can change its teamType after requests were made
  private requestSelector(team, memberInfo) {
    const { teamType, ...selector } = this.membershipProps(team, memberInfo, 'request');
    return selector;
  }

  cancelJoinRequest(team) {
    const user = this.userService.get();
    return this.removeFromRequests(team, { userId: user._id, userPlanetCode: this.stateService.configuration.code });
  }

  toggleTeamMembership(team, leaveTeam, memberInfo) {
    return (memberInfo.fromShelf === true && leaveTeam === true ?
      this.updateShelf(memberInfo) :
      this.updateMembershipDoc(team, leaveTeam, memberInfo)
    ).pipe(
      switchMap(() => leaveTeam ? this.isTeamEmpty(team).pipe(catchError(() => of(false))) : of(team)),
      switchMap((isEmpty) => isEmpty === true ? this.updateTeam({ ...team, status: 'archived' }) : of(team)),
      switchMap((newTeam) => of({ ...team, ...newTeam }))
    );
  }

  archiveTeam(team) {
    return () => this.updateTeam({ ...team, status: 'archived' });
  }

  deleteCommunityLink(team) {
    const communityId = planetAndParentId(this.stateService.configuration);
    const route = this.teamLinkRoute(team.type, team._id);
    return this.getTeamMembers(communityId, true).pipe(switchMap((links) => {
      const link = links.find(val => val.route === route);
      return link ? this.couchService.updateDocument('teams', { ...link, _deleted: true }) : of({});
    }));
  }

  updateMembershipDoc(team, leaveTeam, memberInfo) {
    if (!memberInfo?.userId) {
      return throwError(new Error('Membership user ID is required.'));
    }
    const deleted = leaveTeam ? { _deleted: true } : {};
    const membershipProps = this.membershipProps(team, memberInfo, 'membership');
    return this.couchService.findAll(this.dbName, findDocuments(membershipProps)).pipe(
      map((docs) => docs.length === 0 ? [ membershipProps ] : docs),
      switchMap((membershipDocs: any[]) => this.writeMembershipDocs(
        membershipDocs.map(membershipDoc => this.membershipWriteDoc(
          {
            ...membershipDoc,
            ...memberInfo,
            ...membershipProps,
            ...(membershipProps.userPlanetCode === undefined && membershipDoc.userPlanetCode !== undefined ?
              { userPlanetCode: membershipDoc.userPlanetCode } : {}),
            ...(membershipDoc._rev ? { _id: membershipDoc._id, _rev: membershipDoc._rev } : {})
          },
          deleted
        ))
      ))
    );
  }

  addMembers(team, selected, requests) {
    if (selected.some(user => !user?._id)) {
      return throwError(new Error('Membership user ID is required.'));
    }
    const newMembershipDocs = selected.map(user =>
      this.membershipProps(team, { userId: user._id, userPlanetCode: user.planetCode }, 'membership')
    );
    // Deletions keep the request's fields so they still match the teams replication selector
    const requestsToDelete = requests.filter(request => newMembershipDocs.some(membership => memberCompare(membership, request)))
      .map(request => this.membershipWriteDoc(request, { _deleted: true }));
    return this.writeMembershipDocs([ ...newMembershipDocs, ...requestsToDelete ], newMembershipDocs.length);
  }

  updateAdditionalDocs(newDocs: any[], team, docType: 'transaction' | 'report', opts?: any) {
    const { _id: teamId, teamType, teamPlanetCode } = team;
    const datePlaceholder = this.couchService.datePlaceholder;
    const docs = newDocs.map(newDoc => ({
      createdDate: datePlaceholder,
      ...newDoc,
      updatedDate: datePlaceholder,
      teamId,
      teamType,
      teamPlanetCode,
      docType
    }));
    return this.couchService.bulkDocs(this.dbName, docs, opts);
  }

  changeTeamLeadership(oldLeader, newLeader) {
    const shouldDemoteOldLeader = Boolean(oldLeader?._id) && oldLeader._id !== newLeader?._id && oldLeader.fromShelf !== true;
    return this.freshMembershipDoc(newLeader).pipe(
      // Shelf revisions belong to another database, so preserving them makes unsupported promotions fail closed with a conflict.
      switchMap(freshNewLeader => this.writeMembershipDocs([
        this.membershipWriteDoc(freshNewLeader, { isLeader: true })
      ])),
      switchMap(promotionResponse => shouldDemoteOldLeader ?
        this.freshMembershipDoc(oldLeader).pipe(
          switchMap(freshOldLeader => this.writeMembershipDocs([
            this.membershipWriteDoc(freshOldLeader, { isLeader: false })
          ])),
          map(() => promotionResponse)
        ) : of(promotionResponse)
      )
    );
  }

  // Included for backwards compatibility for older teams where membership was stored in shelf.  Only for member leaving a team.
  updateShelf(membershipDoc) {
    const { userId, teamId } = membershipDoc;
    return this.couchService.get('shelf/' + userId).pipe(switchMap(shelf =>
      this.userService.updateShelf(shelf.myTeamIds.filter(myTeamId => myTeamId !== teamId), 'myTeamIds')
    ));
  }

  // Membership documents contain exactly this persisted schema; other member fields are enriched view data.
  private membershipWriteDoc(member, overrides: any = {}) {
    const {
      _id,
      _rev,
      createdDate,
      updatedDate,
      teamId,
      teamPlanetCode,
      teamType,
      userId,
      userPlanetCode,
      docType,
      isLeader,
      role,
      _deleted
    } = { ...member, ...overrides };
    return {
      ...(_id ? { _id } : {}),
      ...(_rev ? { _rev } : {}),
      ...(createdDate !== undefined ? { createdDate } : {}),
      ...(updatedDate !== undefined ? { updatedDate } : {}),
      teamId,
      teamPlanetCode,
      teamType,
      userId,
      userPlanetCode,
      docType: docType || 'membership',
      ...(isLeader !== undefined ? { isLeader } : {}),
      ...(role !== undefined ? { role } : {}),
      ...(_deleted === true ? { _deleted: true } : {})
    };
  }

  private writeMembershipDocs(docs: any[], requiredResultCount = docs.length) {
    return this.couchService.bulkDocs(this.dbName, docs).pipe(
      switchMap(response => this.validateBulkDocsResponse(response, docs.length, requiredResultCount))
    );
  }

  private freshMembershipDoc(member) {
    if (!member?.userId) {
      return throwError(new Error('Membership user ID is required.'));
    }
    return member._id && member.fromShelf !== true ?
      this.couchService.get(`${this.dbName}/${member._id}`).pipe(map(doc => ({ ...member, ...doc }))) :
      of(member);
  }

  private validateBulkDocsResponse(response: any, expectedCount: number, requiredResultCount = expectedCount) {
    const results = Array.isArray(response) ? response : response?.res;
    if (!Array.isArray(results)) {
      return throwError(new Error('Unexpected bulk document response.'));
    }
    const requiredResults = results.slice(0, requiredResultCount);
    const error = requiredResults.find(result => result?.error);
    if (error) {
      return throwError(error);
    }
    const hasUnexpectedResult = requiredResultCount > expectedCount || requiredResults.length !== requiredResultCount ||
      (requiredResultCount === expectedCount && results.length !== expectedCount) || requiredResults.some(result =>
      typeof result?.id !== 'string' || result.id.length === 0 ||
      typeof result?.rev !== 'string' || result.rev.length === 0
    );
    return hasUnexpectedResult ? throwError(new Error('Unexpected bulk document response.')) : of(response);
  }

  membershipProps(team, memberInfo, docType) {
    const { userId, userPlanetCode, isLeader } = memberInfo;
    const { _id: teamId, teamPlanetCode, teamType } = team;
    return {
      teamId,
      userId,
      teamPlanetCode,
      teamType,
      ...(userPlanetCode !== undefined ? { userPlanetCode } : {}),
      docType,
      ...(isLeader !== undefined ? { isLeader } : {})
    };
  }

  private activeMembershipSelector(team, withAllLinks = false) {
    return {
      teamId: team._id,
      teamPlanetCode: team.teamPlanetCode,
      status: { $or: [ { $exists: false }, { $ne: 'archived' } ] },
      ...(withAllLinks ? {} : { docType: 'membership' })
    };
  }

  getTeamMembers(team, withAllLinks = false) {
    this.usersService.requestUserData();
    return forkJoin([
      this.couchService.findAll(this.dbName, findDocuments(this.activeMembershipSelector(team, withAllLinks))),
      this.couchService.findAll('shelf', findDocuments({ myTeamIds: { $in: [ team._id ] } }, 0)),
      this.usersService.usersListener(true).pipe(take(1)),
      this.couchService.findAll('attachments')
    ]).pipe(map(([ membershipDocs, shelves, users, attachments ]: any[]) => [
      ...membershipDocs.map(doc => ({
        ...doc,
        userDoc: users.find(user => (user.doc.couchId || user._id) === doc.userId && user.doc.planetCode === doc.userPlanetCode),
        attachmentDoc: attachments.find(attachment => attachment._id === avatarCopyId(doc.userId, doc.userPlanetCode))
      })),
      ...shelves.map((shelf: any) => ({ ...shelf, fromShelf: true, docType: 'membership', userId: shelf._id, teamId: team._id }))
    ]));
  }

  getTeamResources(linkDocs: any[]) {
    return this.stateService.getCouchState('resources', 'local').pipe(map((resources: any[]) =>
      linkDocs
        .map(linkDoc => ({
          linkDoc,
          resource: resources.find(resource => resource._id === linkDoc.resourceId)
        }))
        .filter(({ resource }) => resource?.title)
        .sort((a, b) => a.resource.title.localeCompare(b.resource.title))
    ));
  }

  teamIdsWithMembers() {
    const membershipSelector = { docType: 'membership', status: { $or: [ { $exists: false }, { $ne: 'archived' } ] } };
    return forkJoin([
      this.couchService.findAll(this.dbName, findDocuments(membershipSelector, [ 'teamId' ])),
      this.couchService.findAll('shelf', findDocuments({ myTeamIds: { $exists: true } }, [ 'myTeamIds' ]))
    ]).pipe(map(([ memberships, shelves ]: any[]) => new Set<string>([
      ...memberships.map(membership => membership.teamId),
      ...shelves.flatMap(shelf => shelf.myTeamIds)
    ])));
  }

  private isTeamEmpty(team) {
    const firstRow = (db: string, selector: any) => this.couchService.post(db + '/_find', findDocuments(selector, [ '_id' ], 0, 1));
    return firstRow(this.dbName, this.activeMembershipSelector(team)).pipe(
      switchMap((result: any) => result.docs.length > 0 ? of(result) : firstRow('shelf', { myTeamIds: { $in: [ team._id ] } })),
      map(({ docs }) => docs.length === 0)
    );
  }

  sendNotifications(type, members, notificationParams) {
    const notifications = members.filter((user: any) => {
      const userId = user.userId || user._id;
      return this.userService.get()._id !== userId && user.name !== 'satellite';
    }).map((user: any) => this.teamNotification(this.teamNotificationMessage(type, notificationParams), type, user, notificationParams));
    return this.couchService.updateDocument('notifications/_bulk_docs', { docs: notifications });
  }

  teamNotificationMessage(type, { team, newMembersLength = '' }) {
    const user = this.userService.get();
    const memberName = fullName(user) || user.name;
    const truncatedFullName = truncateText(memberName, 22);
    const teamType = team.type || 'team';
    const teamMessage = team.type === 'services' ?
      'the <b>Community Services Directory</b>' :
      `<b>"${truncateText(team.name, 22)}"</b> ${teamType}.`;
    let message;
    switch (type) {
      case 'message':
        message = $localize`<b>${truncatedFullName}</b> has posted a message on ${teamMessage}`;
        break;
      case 'request':
        message = $localize`<b>${truncatedFullName}</b> has requested to join ${teamMessage}`;
        break;
      case 'added':
        message = $localize`You have been added to ${teamMessage}`;
        break;
      case 'rejected':
        message = $localize`You have not been accepted to ${teamMessage}`;
        break;
      case 'removed':
        message = $localize`You have been removed from ${teamMessage}`;
        break;
      default:
        message = $localize`${newMembersLength} member(s) has been added to ${teamMessage}`;
    }
    return message;
  }

  teamNotification(message, type, user, { team, url }) {
    const link = url.split(';')[0];
    const userId = user.userId || user._id;
    const linkParams = type === 'request' ? { activeTab: 'applicantTab' } : {};
    return {
      user: userId,
      message,
      link,
      linkParams,
      item: team._id,
      type: 'team',
      priority: 1,
      status: 'unread',
      time: this.couchService.datePlaceholder,
      userPlanetCode: user.userPlanetCode
    };
  }

  teamActivity(team: any, activity = 'teamVisit') {
    const data = {
      teamId: team._id,
      title: team.title,
      user: this.userService.get().name,
      type: activity,
      teamType: team.teamType,
      teamPlanetCode: team.teamPlanetCode,
      time: this.couchService.datePlaceholder,
      createdOn: this.stateService.configuration.code,
      parentCode: this.stateService.configuration.parentCode
    };
    return this.couchService.updateDocument('team_activities', data);
  }

  linkResourcesToTeam(resources, team) {
    const { teamPlanetCode, teamType } = team;
    const links = resources.map(
      resource => ({
        resourceId: resource.doc._id, sourcePlanet: resource.doc.sourcePlanet, title: resource.doc.title,
        teamId: team._id, teamPlanetCode, teamType, docType: 'resourceLink'
      })
    );
    if (teamPlanetCode !== this.stateService.configuration.code) {
      this.updateSendDocs(resources, teamPlanetCode);
    }
    return this.couchService.bulkDocs('teams', links);
  }

  removeResourceLinks(resourceIds: string[]) {
    const selector = { docType: 'resourceLink', resourceId: { $in: resourceIds }, teamPlanetCode: this.stateService.configuration.code };
    return this.couchService.findAll(this.dbName, findDocuments(selector)).pipe(
      switchMap(links => this.couchService.post(`${this.dbName}/_bulk_docs`, { docs: links.map(link => ({ ...link, _deleted: true })) })),
      map((rows: any[]) => {
        if (rows.some(row => !row.ok)) {
          throw new Error('Some resource links were not removed');
        }
      })
    );
  }

  updateSendDocs(resources, sendTo) {
    this.couchService.bulkDocs('send_items', resources.map(resource => ({ db: 'resources', sendTo, item: resource }))).subscribe();
  }

  ensureServicesDoc() {
    const getServicesDoc = () => this.couchService.get(`${this.dbName}/${planetAndParentId(this.stateService.configuration)}`);
    return getServicesDoc().pipe(
      catchError(error => error.status === 404 ? this.createServicesDoc().pipe(
        // 409: another session created it first. Read back either way so callers get the stored createdDate and _rev
        catchError(createError => createError.status === 409 ? of(null) : throwError(createError)),
        switchMap(getServicesDoc)
      ) : throwError(error))
    );
  }

  private createServicesDoc() {
    const { code, parentCode } = this.stateService.configuration;
    const newServicesDoc = {
      _id: planetAndParentId(this.stateService.configuration),
      createdDate: this.couchService.datePlaceholder,
      teamPlanetCode: `${code}`,
      parentCode: `${parentCode}`,
      description: '',
      requests: [],
      teamType: 'sync',
      type: 'services'
    };
    return this.updateTeam(newServicesDoc);
  }

  teamLinkRoute(mode: 'team' | 'enterprise', teamId: string) {
    return `/${mode}s/view/${teamId}`;
  }

  createServicesLink({ title, route, teamType, icon }) {
    const { code, parentCode } = this.stateService.configuration;
    const newServicesDoc = {
      teamId: planetAndParentId(this.stateService.configuration),
      createdDate: this.couchService.datePlaceholder,
      teamPlanetCode: `${code}`,
      parentCode: `${parentCode}`,
      docType: 'link',
      teamType,
      icon,
      title,
      route
    };
    return this.updateTeam(newServicesDoc);
  }

  updateServicesLink(existingLink: any, { title, route, teamType, icon }) {
    return this.updateTeam({
      ...existingLink,
      title,
      route,
      teamType,
      icon
    });
  }

  getTeamsByUser(userName: string, userPlanetCode: string) {
    const selector = {
      $or: [
        { userId: `org.couchdb.user:${userName}` },
        { userId: `org.couchdb.user:${userName}@${userPlanetCode}` }
      ],
      docType: 'membership'
    };
    return this.couchService.findAll('teams', findDocuments(selector)).pipe(
      switchMap(memberships => {
        const teamIds = memberships.map((doc: any) => doc.teamId);
        return this.couchService.findAll('teams', findDocuments({ _id: { $in: teamIds } }));
      }),
      map(teams => teams.filter((team: any) => team.status !== 'archived').map(team => ({ doc: team })))
    );
  }
}
