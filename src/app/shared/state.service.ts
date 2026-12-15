import { Injectable } from '@angular/core';
import { Subject } from 'rxjs';
import { map, switchMap, filter, catchError } from 'rxjs/operators';

import { CouchService } from '@shared/database/couchdb.service';
import { findDocuments } from '@shared/database/mango-queries';

const pageSize = 1000;

@Injectable({
  providedIn: 'root'
})
export class StateService {

  state: any = { local: {}, parent: {} };
  private stateUpdated = new Subject<any>();
  private inProgress = { local: new Map(), parent: new Map() };

  get configuration(): any {
    const config = this.state.local.configurations?.docs[0] || {};
    const { keys, ...safeConfig } = config;
    return safeConfig;
  }

  constructor(
    private couchService: CouchService
  ) {}

  requestBaseData() {
    const baseDbs = [ 'resources' ];
    baseDbs.forEach(db => {
      if (!this.state.local[db]) {
        this.requestData(db, 'local', { title: 'asc' });
      }
    });
  }

  requestData(db: string, planetField: string, sort?: { [key: string]: 'asc' | 'desc' }) {
    if (this.inProgress[planetField].get(db) !== true) {
      this.inProgress[planetField].set(db, true);
      this.getCouchState(db, planetField, sort).subscribe(() => {});
    }
  }

  getCouchState(db: string, planetField: string, sort?: { [key: string]: 'asc' | 'desc' }) {
    const opts = this.optsFromPlanetField(planetField);
    this.state[planetField] = this.state[planetField] || {};
    this.state[planetField][db] = this.state[planetField][db] || { docs: [], lastSeq: 'now' };
    const isInitialFind = !this.state[planetField][db].loaded;
    const getData = isInitialFind ? this.getAll(db, opts, planetField, sort && [ sort ]) : this.getChanges(db, opts, planetField);
    return getData.pipe(
      map((changes) => {
        const newData = this.combineChanges(this.state[planetField][db].docs, changes, sort);
        // Paging stops at the first page that is not full
        const inProgress = isInitialFind && changes.length === pageSize;
        this.state[planetField][db].docs = newData;
        if (!inProgress) {
          this.state[planetField][db].loaded = true;
        }
        this.stateUpdated.next({ newData, db, planetField, inProgress });
        this.inProgress[planetField].set(db, inProgress);
        return newData;
      }),
      catchError(() => {
        this.inProgress[planetField].set(db, false);
        this.stateUpdated.next({ newData: this.state[planetField][db].docs, db, planetField, inProgress: false, failed: true });
        return [];
      })
    );
  }

  optsFromPlanetField(planetField: string) {
    switch (planetField) {
      case 'parent':
        return { domain: this.configuration.parentDomain };
      case 'local':
        return {};
      default:
        return { domain: planetField };
    }
  }

  getAll(db: string, opts: any, planetField: string, sort: any = 0) {
    return this.getChanges(db, opts, planetField).pipe(switchMap((changes) => {
      // The pages only add or update rows, so ones deleted since a partial load have to be removed here
      const state = this.state[planetField][db];
      state.docs = this.combineChanges(state.docs, changes.filter((doc: any) => doc._deleted), undefined);
      return this.couchService.findAllStream(db, findDocuments({
        _id: { $gt: null }
      }, 0, sort, pageSize), opts);
    }));
  }

  getChanges(db: string, opts: any, planetField: string) {
    return this.couchService.get(
      db + '/_changes?include_docs=true&since=' + (this.state[planetField][db].lastSeq || 'now'), opts
    ).pipe(map((res: any) => {
      this.state[planetField][db].lastSeq = res.last_seq;
      return res.results.filter((r: any) => r.doc._id.indexOf('_design') === -1).map((r: any) => r.doc);
    }));
  }

  couchStateListener(db: string) {
    return this.stateUpdated.pipe(filter((stateObj: { newData, db, planetField, inProgress, failed? }) => db === stateObj.db));
  }

  combineChanges(docs: any[], changesDocs: any[], sort) {
    const docsById = new Map(docs.map((doc: any) => [ doc._id, doc ]));
    changesDocs.forEach((cDoc: any) => {
      if (cDoc._deleted === true) {
        docsById.delete(cDoc._id);
      } else {
        docsById.set(cDoc._id, cDoc);
      }
    });
    const combinedDocs = [ ...docsById.values() ];
    if (sort !== undefined && docs.length > 0 && changesDocs.length > 0) {
      return this.sortDocs(combinedDocs, sort);
    }
    return combinedDocs;
  }

  sortDocs(docs, sort) {
    const [ sortField, sortDirection ] = Object.entries(sort)[0];
    const sortVal = (val: any) => typeof val === 'string' ? val.toLowerCase() : val;
    const direction = sortDirection === 'asc' ? 1 : -1;
    return docs.sort((a, b) => sortVal(a[sortField]) > sortVal(b[sortField]) ? direction : -1 * direction);
  }

}
