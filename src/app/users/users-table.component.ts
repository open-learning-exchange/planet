import {
  Component, OnInit, OnDestroy, ViewChild, AfterViewInit, Input, Output, EventEmitter, OnChanges
} from '@angular/core';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatPaginator } from '@angular/material/paginator';
import { MatSort, MatSortHeader } from '@angular/material/sort';
import {
  MatTableDataSource, MatTable, MatColumnDef, MatHeaderCellDef, MatHeaderCell, MatCellDef, MatCell,
  MatHeaderRowDef, MatHeaderRow, MatRowDef, MatRow, MatNoDataRow
} from '@angular/material/table';
import { SelectionModel } from '@angular/cdk/collections';
import { Router, ActivatedRoute } from '@angular/router';
import { Subject, Observable, defer } from 'rxjs';
import { takeUntil, finalize, switchMap, tap } from 'rxjs/operators';
import { NgClass, DatePipe } from '@angular/common';
import { MatCheckbox } from '@angular/material/checkbox';
import { MatChipSet, MatChip, MatChipRemove } from '@angular/material/chips';
import { MatProgressBar } from '@angular/material/progress-bar';
import { MatIcon } from '@angular/material/icon';
import { MatButton } from '@angular/material/button';

import {
  filterSpecificFieldsByWord, composeFilterFunctions, filterFieldExists, sortNumberOrString, filterDropdowns, filterAdmin, trackById
} from '@shared/tables/table.helpers';
import { PaginatedSelection } from '@shared/tables/paginated-selection.helpers';
import { UserService } from '@shared/auth/user.service';
import { StateService } from '@shared/state.service';
import { DialogsPromptComponent } from '@shared/dialogs/dialogs-prompt.component';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { AvatarComponent, mayHaveAvatar } from '@shared/ui/avatar.component';
import { PlanetRoleComponent } from '@shared/auth/planet-role.component';

import { UsersService } from './users.service';
import { UsersProfileDialogService } from './users-profile/users-profile-dialog.service';

export class TableState {
  isOnlyManagerSelected = false;
  selectedChild: any = {};
  filterType = 'local';
}

@Component({
  selector: 'planet-users-table',
  templateUrl: './users-table.component.html',
  styleUrls: ['./users-table.scss'],
  imports: [
    NgClass,
    PlanetLoadingSpinnerComponent,
    MatTable,
    MatSort,
    MatColumnDef,
    MatHeaderCellDef,
    MatHeaderCell,
    MatCheckbox,
    MatCellDef,
    MatCell,
    MatSortHeader,
    MatChipSet,
    MatChip,
    MatProgressBar,
    PlanetRoleComponent,
    MatIcon,
    MatChipRemove,
    MatButton,
    MatHeaderRowDef,
    MatHeaderRow,
    MatRowDef,
    MatRow,
    MatNoDataRow,
    MatPaginator,
    DatePipe,
    AvatarComponent
  ]
})
export class UsersTableComponent implements OnInit, OnDestroy, AfterViewInit, OnChanges {

  @Input() displayedColumns = [ 'select', 'profile', 'name', 'visitCount', 'joinDate', 'lastLogin', 'roles', 'action' ];
  @Input() users: any[];
  mayHaveAvatar = mayHaveAvatar;
  @Input() containerClass: string;
  @Input() matSortActive = '';
  @Input() isDialog = false;
  @Input()
  get search() {
    return this.usersTable.filter;
  }
  set search(newSearch: string) {
    this.usersTable.filter = newSearch || ' ';
  }
  #filter: { 'doc.roles': string, 'doc.planetCode': string } = { 'doc.roles' : '', 'doc.planetCode': '' };
  @Input()
  get filter() {
    return this.#filter;
  }
  set filter(newFilter) {
    // Trigger filter changes in the Material table
    this.usersTable.filter = this.usersTable.filter;
    this.#filter = newFilter;
  }
  #tableState: TableState;
  @Input()
  get tableState(): TableState {
    return this.#tableState;
  }
  set tableState(newState: TableState) {
    this.filter['doc.planetCode'] = newState.selectedChild.code ||
      (newState.filterType === 'associated' ? undefined : this.configuration.code);
    this.filterType = newState.filterType;
    this.#tableState = newState;
    this.updateColumns();
  }
  get tableData() {
    return this.usersTable;
  }
  @Input() shouldOpenProfileDialog = false;
  @Input() isLoading = false;
  @Output() tableStateChange = new EventEmitter<TableState>();
  @Output() tableDataChange = new EventEmitter<any[]>();
  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(MatPaginator) paginator: MatPaginator;
  usersTable = new MatTableDataSource();
  filterType = 'local';
  isUserAdmin = false;
  columns: string[] = [];
  selection = new SelectionModel(true, [], true,
    (o1, o2) => !!o1 && !!o2 && o1._id === o2._id && o1.planetCode === o2.planetCode
  );
  pageSelection = new PaginatedSelection(this.selection, { selectValue: (row: any) => row.doc });
  private onDestroy$ = new Subject<void>();
  isOnlyManagerSelected = false;
  configuration = this.stateService.configuration;
  promptDialog: MatDialogRef<DialogsPromptComponent>;
  trackById = trackById;

  constructor(
    private dialog: MatDialog,
    private usersProfileDialogService: UsersProfileDialogService,
    private userService: UserService,
    private usersService: UsersService,
    private router: Router,
    private route: ActivatedRoute,
    private stateService: StateService,
    private planetMessageService: PlanetMessageService,
    private dialogsLoadingService: DialogsLoadingService
  ) {}

  ngOnInit() {
    this.isUserAdmin = this.userService.get().isUserAdmin;
    this.updateColumns();
    this.usersTable.sortingDataAccessor = (item: any, property) => {
      if (item[property]) {
        return sortNumberOrString(item, property);
      }
      if (item.health && item.health[property]) {
        return sortNumberOrString(item.health, property);
      }
      return sortNumberOrString(item.doc, property);
    };
    this.selection.changed.pipe(takeUntil(this.onDestroy$)).subscribe(() => {
      this.tableState = { ...this.tableState, isOnlyManagerSelected: this.onlyManagerSelected() };
    });
    this.usersTable.filterPredicate = this.filterPredicate();
    this.pageSelection.connect(this.usersTable, this.onDestroy$, { keepFilteredOut: this.isDialog });
    this.usersTable.connect().pipe(takeUntil(this.onDestroy$)).subscribe(data => {
      if (this.usersTable.paginator) {
        this.tableDataChange.emit(data);
      }
    });
  }

  ngOnChanges() {
    this.usersTable.data = this.users;
    if (this.isDialog) {
      this.displayedColumns = [ 'select', 'profile', 'name', 'visitCount', 'joinDate', 'lastLogin', 'roles' ];
    }
    this.updateColumns();
  }

  updateColumns() {
    const showActions = this.isUserAdmin && this.filterType === 'local' && !this.isDialog;
    const showSelect = this.isUserAdmin || this.isDialog;
    this.columns = this.displayedColumns.filter(column =>
      (column !== 'action' || showActions) && (column !== 'select' || showSelect)
    );
  }

  ngOnDestroy() {
    this.onDestroy$.next();
    this.onDestroy$.complete();
  }

  ngAfterViewInit() {
    this.usersTable.sort = this.sort;
    this.usersTable.paginator = this.paginator;
  }

  onlyManagerSelected() {
    return this.selection.selected.every((user) => user.isUserAdmin === true);
  }

  gotoProfileView(userName: string) {
    if (this.isDialog) {
      return;
    }
    if (this.shouldOpenProfileDialog) {
      const code = this.tableState.selectedChild.code ? { planet: this.tableState.selectedChild.code } : null;
      this.usersProfileDialogService.open({ member: { name: userName, userPlanetCode: code } });
      return;
    }
    const optParams = this.tableState.selectedChild.code ? { planet: this.tableState.selectedChild.code } : {};
    this.router.navigate([ 'profile', userName, optParams ], { relativeTo: this.route });
  }

  filterPredicate() {
    return (data, filter) => composeFilterFunctions([
      filterDropdowns({ ...this.filter, 'doc.roles': this.filter['doc.roles'] === 'admin' ? '' : this.filter['doc.roles'] }),
      filterFieldExists([ 'doc.requestId' ], this.filterType === 'associated'),
      filterSpecificFieldsByWord([ 'fullName' , 'doc.name' ]),
      () => this.filter['doc.roles'] === 'admin' ? filterAdmin(data, filter) : true
    ])(data, filter);
  }

  deleteClick(user, event) {
    event.stopPropagation();
    this.openUserPrompt({
      user,
      changeType: 'delete',
      extraMessage: user.requestId ? $localize`Planet associated with it will be disconnected.` : '',
      request: () => this.usersService.deleteUser(user),
      onSuccess: () => this.planetMessageService.showMessage($localize`User deleted: ${user.name}`),
      errorMessage: $localize`There was a problem deleting this user.`
    });
  }

  deactivateClick(user: any, event: Event) {
    event.stopPropagation();
    this.openUserPrompt({
      user,
      changeType: 'deactivate',
      extraMessage: $localize`Deactivating will remove all active roles for this user.`,
      request: () => this.usersService.setRoles(user, []),
      onSuccess: () => {
        this.usersService.requestUsers(true);
        this.planetMessageService.showMessage($localize`User deactivated: ${user.name}`);
      },
      errorMessage: $localize`There was an error deactivating user.`
    });
  }

  private openUserPrompt({ user, changeType, extraMessage, request, onSuccess, errorMessage }: {
    user: any;
    changeType: string;
    extraMessage: string;
    request: () => Observable<any>;
    onSuccess: () => void;
    errorMessage: string;
  }) {
    this.promptDialog = this.dialog.open(DialogsPromptComponent, {
      data: {
        okClick: {
          // Deferred so the request reads the user doc when OK is clicked rather than when the dialog opens
          request: defer(request),
          onNext: () => {
            this.selection.deselect(user);
            onSuccess();
            this.promptDialog.close();
          },
          onError: () => this.planetMessageService.showAlert(errorMessage)
        },
        amount: 'single',
        changeType,
        type: 'user',
        displayName: user.name,
        extraMessage,
        extraMessageType: 'supplementary'
      }
    });
  }

  removeRole(user: any, roleIndex: number) {
    this.usersService.setRolesForUsers([ user ], [ ...user.roles.slice(0, roleIndex), ...user.roles.slice(roleIndex + 1) ]).subscribe(
      () => this.planetMessageService.showUndo($localize`Role removed from ${user.name}`).pipe(
        switchMap(() => this.usersService.restoreRoles(user))
      ).subscribe({ error: () => this.planetMessageService.showAlert($localize`Couldn't restore ${user.name}'s roles`) }),
      () => this.planetMessageService.showAlert($localize`There was an error removing the member\'s role`)
    );
  }

  toggleStatus(event, user, type: 'admin' | 'manager', isDemotion: boolean) {
    event.stopPropagation();
    const request = () => (type === 'manager' ? this.usersService.toggleManagerStatus(user) :
      isDemotion ? this.usersService.demoteFromAdmin(user) : this.usersService.promoteToAdmin(user)
    ).pipe(tap({ error: () => {
      // The prompt holds the old _rev, so a retry from it could only conflict again
      this.promptDialog.close();
      this.usersService.requestUsers(true);
    } }));
    this.openUserPrompt({
      user,
      changeType: isDemotion ? 'demote' : 'promote',
      extraMessage: isDemotion ?
        $localize`They get back the roles they had before.` :
        $localize`Admins can change every member, all content and the settings of this planet.`,
      request,
      onSuccess: () => {
        this.usersService.requestUsers(true);
        this.planetMessageService.showMessage($localize`${user.name} ${isDemotion ? 'demoted from' : 'promoted to'} ${type}`);
      },
      errorMessage: $localize`There was an error ${isDemotion ? 'demoting' : 'promoting'} user`
    });
  }

  setRoles(user, roles, event) {
    event.stopPropagation();
    this.dialogsLoadingService.start();
    this.usersService.setRoles(user, roles).pipe(
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe(() => {
      this.usersService.requestUsers(true);
      this.planetMessageService.showMessage($localize`${user.name} roles modified`);
    }, () => this.planetMessageService.showAlert($localize`There was an error modifying ${user.name} roles`));
  }

}
