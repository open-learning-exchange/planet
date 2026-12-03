import { financeChartOptions, memberAvatarAttachment, memberCompare } from './teams.utils';
import { TeamsViewComponent } from './teams-view.component';

describe('team member helpers', () => {
  it('does not treat matching user IDs from different planets as the same member', () => {
    expect(memberCompare(
      { userId: 'org.couchdb.user:leader', userPlanetCode: 'planet-a' },
      { userId: 'org.couchdb.user:leader', userPlanetCode: 'planet-b' }
    )).toBe(false);
  });

  it('does not grant leader access from a non-authoritative membership document', () => {
    const component = Object.create(TeamsViewComponent.prototype) as any;
    component.requests = [];
    component.members = [ {
      userId: 'org.couchdb.user:member',
      userPlanetCode: 'local',
      isLeader: true
    } ];
    component.planetCode = 'local';
    component.route = { snapshot: { params: {} } };

    component.setStatus(
      {},
      { userId: 'org.couchdb.user:actual-leader', userPlanetCode: 'local' },
      { _id: 'org.couchdb.user:member', planetCode: 'local' }
    );

    expect(component.isUserLeader).toBe(false);
  });

  it('derives custom labels from the current team document', () => {
    const component = Object.create(TeamsViewComponent.prototype) as any;
    component.team = { customVoiceLabels: [ 'Initial' ] };
    expect(component.customVoiceLabels).toEqual([ 'Initial' ]);

    component.team = { customVoiceLabels: [ 'Updated' ] };
    expect(component.customVoiceLabels).toEqual([ 'Updated' ]);
  });

  it('limits planet-level label managers to locally owned teams', () => {
    const component = Object.create(TeamsViewComponent.prototype) as any;
    component.isUserLeader = false;
    component.planetCode = 'local';
    component.team = { teamPlanetCode: 'remote' };
    component.user = { isUserAdmin: false };
    component.userService = { doesUserHaveRole: () => true };

    expect(component.canManageLabels).toBe(false);

    component.team.teamPlanetCode = 'local';
    expect(component.canManageLabels).toBe(true);
  });

  it('allows a team leader to manage labels regardless of the team planet', () => {
    const component = Object.create(TeamsViewComponent.prototype) as any;
    component.isUserLeader = true;
    component.planetCode = 'local';
    component.team = { teamPlanetCode: 'remote' };
    component.user = { isUserAdmin: false };
    component.userService = { doesUserHaveRole: () => false };

    expect(component.canManageLabels).toBe(true);
  });
});

describe('memberAvatarAttachment', () => {
  it('reads an associated account\'s photo from the replicated copy even when its row carries the local code', () => {
    const member = {
      userId: 'org.couchdb.user:admin@community',
      userPlanetCode: 'nation',
      attachmentDoc: { _attachments: { img: { digest: 'md5-home' } } }
    };

    expect(memberAvatarAttachment(member, 'nation')).toEqual({ digest: 'md5-home' });
  });
});

describe('finance chart options', () => {
  const tooltipLabel = (options, value: number) =>
    options.plugins.tooltip.callbacks.label({ dataset: { label: 'Credit' }, parsed: { y: value } });
  const tick = (options, value: number) => options.scales.y.ticks.callback(value);

  it('prints values in the planet currency, like the tables', () => {
    const options = financeChartOptions('en-US', { code: 'GTQ', symbol: 'Q' });

    expect(tooltipLabel(options, 1500)).toBe('Credit: Q1,500.00');
    expect(tick(options, 1500)).toBe('Q1,500');
  });

  it('falls back to the currency pipe default without a configured currency', () => {
    expect(tooltipLabel(financeChartOptions('en-US', {}, '1.0-2'), 1500.5)).toBe('Credit: $1,500.5');
  });
});
