import { MyPlanetTableComponent } from './myplanet-table.component';

describe('MyPlanetTableComponent', () => {
  it('sorts Last Synced on the date each row shows', () => {
    const component = new MyPlanetTableComponent({} as any);
    component.ngOnInit();
    const rows = [ { name: 'newest', time: 3 }, { name: 'oldest', last_synced: 1 }, { name: 'middle', time: 2, last_synced: 4 } ];

    const sorted = component.myPlanets.sortData(rows, { active: 'last_synced', direction: 'asc' } as any);

    expect(sorted.map(({ name }: any) => name)).toEqual([ 'oldest', 'middle', 'newest' ]);
  });
});
