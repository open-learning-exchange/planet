import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { MatTableDataSource } from '@angular/material/table';

@Component({
  template: `
    <span class="margin-lr-5"><ng-container i18n>Showing {{table.filteredData.length}} of {{table.data.length}} </ng-container>
      <ng-container i18n>{labelFor, select,
        resources {{table.data.length, plural, =0 {resources} =1 {resource} other {resources}}}
        courses {{table.data.length, plural, =0 {courses} =1 {course} other {courses}}}
      }</ng-container>
    </span>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  selector: 'planet-filtered-amount'
})
export class PlanetFilteredAmountComponent {

  @Input() table = new MatTableDataSource();
  @Input() labelFor = 'resources';

}
