import { Injectable } from '@angular/core';
import { defaultIfEmpty, map } from 'rxjs/operators';

import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { CouchService } from '@shared/database/couchdb.service';
import { filterSpecificFields } from '@shared/tables/table.helpers';

import { attachNamesToPlanets } from '../../manager-dashboard/reports/reports.utils';
import { hasResourceFile } from '../../resources/resources.utils';

const userColumns = [ { key: 'Full Name', label: $localize`Full Name` }, { key: 'name', label: $localize`Username` } ];
const listColumns = {
  resources: [ { key: 'title', label: $localize`Title` } ],
  courses: [ { key: 'courseTitle', label: $localize`Title` } ],
  _users: userColumns,
  child_users: userColumns,
  communityregistrationrequests: [
    { key: 'name', label: $localize`Name` }, { key: 'code', label: $localize`Code` }, { key: 'localDomain', label: $localize`URL` }
  ]
};

@Injectable()
export class DialogsListService {

  constructor(
    private stateService: StateService,
    private userService: UserService,
    private couchService: CouchService
  ) {}

  defaultSelectorFunctions() {
    const users = (user) => {
      const { _id, roles, isUserAdmin, requestId } = user;
      return (
        _id !== this.userService.get()._id && _id !== 'org.couchdb.user:satellite' &&
        (roles.indexOf('learner') > -1 || roles.indexOf('leader') > -1 || isUserAdmin === true) &&
        requestId === undefined
      );
    };
    return {
      _users: users,
      child_users: users
    };
  }

  filterResults(data, selector) {
    return data.filter(item => {
      if (selector instanceof Function) {
        return selector(item);
      }
      return Object.entries(selector).reduce((match, [ field, value ]) => item[field] === value, false);
    });
  }

  getListAndColumns(db: string, selector?: any, planetField: string = 'local') {
    selector = selector || this.defaultSelectorFunctions()[db];
    if (db === '_users') {
      return this.couchService.findAll('_users').pipe(
        map((newData: any[]) => newData.map(user => {
          const { requestId, _attachments, ...profile } = this.userService.getUserProperties(user);
          return profile;
        })),
        map((newData) => ({ tableData: this.filterResults(newData, selector), columns: listColumns[db] }))
      );
    }
    return this.stateService.getCouchState(db, planetField).pipe(
      defaultIfEmpty([]),
      map((newData: any) => {
        if (db === 'communityregistrationrequests') {
          newData = attachNamesToPlanets(newData).map(
            ({ doc, nameDoc }) => ({ doc, nameDoc, ...doc, name: nameDoc ? nameDoc.name : doc.name })
          );
        }
        const tableData = selector ? this.filterResults(newData, selector) : newData;
        return { tableData, columns: listColumns[db] };
      })
    );
  }

  attachDocsData(db: string, field: string, callback: () => void, initialSelection?: any[]) {
    return this.getListAndColumns(db).pipe(map((res) => {
      res.tableData = db === 'resources' ? res.tableData.filter((tableValue: any) => hasResourceFile(tableValue)) : res.tableData;
      return ({ okClick: callback,
        filterPredicate: filterSpecificFields([ field ]),
        itemDescription: db,
        nameProperty: field,
        selectionOptional: true,
        allowMulti: true,
        initialSelection,
        ...res
      });
    }));
  }

}
