import { ChangeDetectionStrategy, Component, Inject, LOCALE_ID, WritableSignal, computed, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { MatButton, MatIconButton } from '@angular/material/button';
import { MatDatepicker, MatDatepickerInput } from '@angular/material/datepicker';
import { MatFormField, MatLabel } from '@angular/material/form-field';
import { MatIcon } from '@angular/material/icon';
import { MatOption, MatSelect } from '@angular/material/select';
import { MatTooltip } from '@angular/material/tooltip';

import { AppSourceFilter, appSources } from '@shared/android/app-source';
import { CsvService } from '@shared/export/csv.service';
import { formatDate } from '@shared/utils';

import { ActivityDateField, activityDateFields } from '../reports.constants';
import { WeekCount, addDays, voicesCreatedLabel, weekEndOf, weeklyCounts } from '../reports.utils';

interface ComparisonMetric {
  label: string;
  rows: any[];
  dateField: ActivityDateField;
  hasSource: boolean;
  count?: (rows: any[]) => number;
}

const thursday = 4;
const trendWeeks = 8;
const uniqueUsers = (rows: any[]) => new Set(rows.map(({ user }) => user)).size;

@Component({
  selector: 'planet-reports-comparison',
  templateUrl: './reports-comparison.component.html',
  styleUrls: [ './reports-comparison.component.scss' ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    NgTemplateOutlet, MatButton, MatIconButton, MatDatepicker, MatDatepickerInput, MatFormField, MatLabel, MatIcon, MatOption, MatSelect,
    MatTooltip
  ]
})
export class ReportsComparisonComponent {

  readonly logins = input.required<any[]>();
  readonly resourceViews = input.required<any[]>();
  readonly courseViews = input.required<any[]>();
  readonly steps = input.required<any[]>();
  readonly chats = input.required<any[]>();
  readonly voices = input.required<any[]>();
  readonly app = input.required<AppSourceFilter>();
  readonly members = input.required<any[]>();
  readonly today = input.required<Date>();
  readonly isChildPlanet = input(false);
  readonly planetName = input('');

  readonly weekday = signal(thursday);
  readonly weekDate = signal<Date | null>(null);
  readonly compareDate = signal<Date | null>(null);

  readonly latestWeekEnd = computed(() => addDays(weekEndOf(this.today(), this.weekday()), -7));
  readonly weekEnd = computed(() => this.completeWeekEnd(this.weekDate() || this.latestWeekEnd()));
  readonly weekBefore = computed(() => addDays(this.weekEnd(), -7));
  readonly compareEnd = computed(() => {
    const compareEnd = this.completeWeekEnd(this.compareDate() || this.weekBefore());
    return this.isSameDay(compareEnd, this.weekEnd()) ? this.weekBefore() : compareEnd;
  });
  readonly lastCompareEnd = computed(() => this.isSameDay(this.compareEnd(), this.weekBefore()) ? this.weekBefore() : this.latestWeekEnd());
  readonly weekEnds = computed(() => {
    const trend = Array.from({ length: trendWeeks }, (_, index) => addDays(this.weekEnd(), -7 * index).getTime());
    return [ ...new Set([ ...trend, this.compareEnd().getTime() ]) ].sort((a, b) => a - b).map(time => new Date(time));
  });

  readonly metrics = computed<ComparisonMetric[]>(() => {
    const namedLogins = this.logins().filter(({ user }) => user);
    const { login, activity, chat } = activityDateFields;
    return [
      { label: $localize`Unique Member Visits`, rows: namedLogins, dateField: login, hasSource: true, count: uniqueUsers },
      { label: $localize`Total Member Visits`, rows: namedLogins, dateField: login, hasSource: true },
      { label: $localize`Resource Views`, rows: this.resourceViews(), dateField: activity, hasSource: true },
      { label: $localize`Course Views`, rows: this.courseViews(), dateField: activity, hasSource: true },
      { label: $localize`Steps Completed`, rows: this.steps(), dateField: activity, hasSource: false },
      ...(this.isChildPlanet() ? [] : [ { label: $localize`Chat Usage`, rows: this.chats(), dateField: chat, hasSource: false } ]),
      { label: voicesCreatedLabel(this.isChildPlanet()), rows: this.voices(), dateField: activity, hasSource: false }
    ];
  });
  readonly cards = computed(() => this.metrics().map(metric => this.card(metric)));
  readonly countedCards = computed(() => this.cards().filter(({ isCounted }) => isCounted));
  readonly sources = computed(() => {
    const active = appSources.filter(({ value }) => this.cards().some(
      ({ hasSource, weeks }) => hasSource && weeks.some(({ bySource }) => bySource[value] > 0)
    ));
    return this.app() === '' && active.length > 1 ? active : [];
  });
  readonly changes = computed(() => ({
    up: this.countedCards().filter(({ change }) => change > 0).length,
    down: this.countedCards().filter(({ change }) => change < 0).length,
    unchanged: this.countedCards().filter(({ change }) => change === 0).length
  }));
  readonly hasActivity = computed(() => this.countedCards().some(({ highest }) => highest > 0));

  readonly weekdays = Array.from({ length: 7 }, (_, value) => ({
    value,
    // 4 January 2026 was a Sunday
    label: new Date(2026, 0, 4 + value).toLocaleDateString(this.localeId, { weekday: 'long' })
  }));
  private readonly weekFormat = new Intl.DateTimeFormat(this.localeId, { month: 'short', day: 'numeric', year: 'numeric' });

  constructor(
    private csvService: CsvService,
    @Inject(LOCALE_ID) private localeId: string
  ) {}

  weekLabel(endDate: Date) {
    return this.weekFormat.formatRange(addDays(endDate, -6), endDate);
  }

  stepWeek(date: WritableSignal<Date | null>, endDate: Date, weeks: number) {
    date.set(addDays(endDate, 7 * weeks));
  }

  isSameDay(a: Date, b: Date) {
    return a.getTime() === b.getTime();
  }

  changeText(change: number, percent: number | null) {
    const signed = (value: number) => value > 0 ? `+${value}` : `${value}`;
    return percent === null ? signed(change) : `${signed(change)} (${signed(percent)}%)`;
  }

  trendLabel({ label, weeks }: { label: string, weeks: WeekCount[] }) {
    return `${label}: ${weeks.map(({ endDate, total }) => `${this.weekLabel(endDate)}: ${total}`).join('; ')}`;
  }

  usesSeveralSources({ current }: { current: WeekCount }) {
    return Object.values(current.bySource).reduce((sum, count) => sum + count, 0) > current.total;
  }

  downloadCSV() {
    const appLabel = appSources.find(({ value }) => value === this.app())?.label || $localize`All`;
    const data = this.countedCards().flatMap(({ label, weeks, hasSource }) => [
      this.csvRow(label, appLabel, weeks, ({ total }) => total),
      ...(hasSource ? this.sources() : []).map(source => this.csvRow(label, source.label, weeks, ({ bySource }) => bySource[source.value]))
    ]);
    this.csvService.exportCSV({
      data,
      title: `${this.planetName() || $localize`Reports`}_Comparison_${formatDate(new Date())}`
    });
  }

  private csvRow(metric: string, source: string, weeks: WeekCount[], countOf: (week: WeekCount) => number) {
    const { change, percent } = this.changeBetween(
      countOf(this.weekEnding(weeks, this.weekEnd())), countOf(this.weekEnding(weeks, this.compareEnd()))
    );
    return {
      [$localize`Metric`]: metric,
      [$localize`Source`]: source,
      ...Object.fromEntries(weeks.map(week => [ this.weekLabel(week.endDate), countOf(week) ])),
      [$localize`Week`]: this.weekLabel(this.weekEnd()),
      [$localize`Compared week`]: this.weekLabel(this.compareEnd()),
      [$localize`Net Change`]: change,
      [$localize`Percent Change`]: percent ?? ''
    };
  }

  private card({ label, rows, dateField, hasSource, count }: ComparisonMetric) {
    const weeks = weeklyCounts(rows, dateField, this.weekEnds(), { app: this.app(), members: this.members() }, count);
    const current = this.weekEnding(weeks, this.weekEnd());
    const compared = this.weekEnding(weeks, this.compareEnd());
    return {
      label, hasSource, weeks, current, compared,
      isCounted: hasSource || this.app() === '',
      highest: Math.max(...weeks.map(({ total }) => total)),
      ...this.changeBetween(current.total, compared.total)
    };
  }

  private weekEnding(weeks: WeekCount[], endDate: Date) {
    return weeks.find(week => this.isSameDay(week.endDate, endDate));
  }

  private changeBetween(current: number, compared: number) {
    const change = current - compared;
    return { change, percent: compared > 0 ? Math.round(change / compared * 100) : null };
  }

  private completeWeekEnd(date: Date) {
    const weekEnd = weekEndOf(date, this.weekday());
    return weekEnd > this.latestWeekEnd() ? this.latestWeekEnd() : weekEnd;
  }

}
