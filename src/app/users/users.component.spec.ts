
import { TestBed } from '@angular/core/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BrowserAnimationsModule } from '@angular/platform-browser/animations';

import { MaterialModule } from '@shared/material.module';
import { CouchService } from '@shared/database/couchdb.service';
import { UserService } from '@shared/auth/user.service';

import { UsersComponent } from './users.component';

describe('Users', () => {

  const setup = () => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule.withRoutes([]), FormsModule, CommonModule, MaterialModule, BrowserAnimationsModule, UsersComponent],
      providers: [CouchService, UserService, provideHttpClient(withInterceptorsFromDi()), provideHttpClientTesting()]
    });
    const fixture = TestBed.createComponent(UsersComponent);
    const comp = fixture.componentInstance;
    return { fixture, comp };
  };

  it('Should be a UsersComponent', () => {
    const { comp } = setup();
    expect(comp instanceof UsersComponent).toBe(true);
  });

  it('clears the association filter along with the role', () => {
    const { comp } = setup();
    comp.changePlanetFilter('associated');
    comp.onFilterChange('manager');
    comp.searchChanged('ann');
    expect(comp.activeFilters.length).toBe(2);

    comp.resetFilter();

    expect(comp.tableState.filterType).toBe('local');
    expect(comp.activeFilters).toEqual([]);
    expect(comp.searchValue).toBe('');
  });
});
