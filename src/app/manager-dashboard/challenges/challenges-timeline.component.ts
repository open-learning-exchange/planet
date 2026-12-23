import { Component, OnInit } from '@angular/core';
import { DatePipe, DecimalPipe, NgClass } from '@angular/common';
import { RouterLink } from '@angular/router';
import { finalize, switchMap } from 'rxjs/operators';

import { MaterialModule } from '@shared/material.module';
import { ChallengesProgressService } from '@shared/challenges/challenges-progress.service';
import { ChallengesService, PlanetChallenge } from '@shared/challenges/challenges.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { ChallengesManagerService } from './challenges-manager.service';

interface TimelineRow {
  challenge: PlanetChallenge;
  status: 'running' | 'upcoming' | 'ended';
  left: number;
  width: number;
}

@Component({
  templateUrl: './challenges-timeline.component.html',
  styleUrls: [ './challenges-timeline.component.scss' ],
  imports: [ MaterialModule, RouterLink, NgClass, DatePipe, DecimalPipe, PlanetLoadingSpinnerComponent ]
})
export class ChallengesTimelineComponent implements OnInit {

  isLoading = true;
  rows: TimelineRow[] = [];
  others: PlanetChallenge[] = [];
  months: { start: Date, width: number }[] = [];
  todayLeft = 0;
  totals: Record<string, { earned: number, learners: number }> = {};

  constructor(
    private challengesService: ChallengesService,
    private challengesProgressService: ChallengesProgressService,
    private challengesManagerService: ChallengesManagerService,
    private dialogsLoadingService: DialogsLoadingService,
    private planetMessageService: PlanetMessageService
  ) {}

  get currency() {
    return this.challengesService.currencySymbol;
  }

  ngOnInit() {
    this.load();
  }

  load() {
    this.challengesService.getChallenges().pipe(finalize(() => this.isLoading = false)).subscribe({
      next: challenges => this.setChallenges(challenges),
      error: () => this.planetMessageService.showAlert($localize`There was a problem loading the challenges.`)
    });
  }

  // The list holds normalized challenges, so enabling writes over the stored doc
  enable(challenge: PlanetChallenge) {
    this.dialogsLoadingService.start();
    this.challengesManagerService.getChallenge(challenge._id).pipe(
      switchMap(stored => this.challengesManagerService.setEnabled(stored, true)),
      finalize(() => this.dialogsLoadingService.stop())
    ).subscribe({
      next: () => this.load(),
      error: () => this.planetMessageService.showAlert($localize`There was a problem updating the challenge.`)
    });
  }

  private setChallenges(challenges: PlanetChallenge[]) {
    const today = new Date();
    // Older challenges move to the plain list, so the timeline and its totals queries don't grow forever
    const shownFrom = new Date(today.getFullYear(), today.getMonth() - 3, today.getDate());
    const scheduled = challenges
      .map(challenge => ({ challenge, ...this.challengesService.challengeWindow(challenge) }))
      .filter(({ challenge, start, end }) => challenge.enabled && start && end && end >= shownFrom)
      .sort((a, b) => a.start.getTime() - b.start.getTime());
    this.others = challenges.filter(challenge => !scheduled.some(row => row.challenge === challenge));
    const first = new Date(Math.min(today.getTime(), ...scheduled.map(({ start }) => start.getTime())));
    const last = new Date(Math.max(today.getTime(), ...scheduled.map(({ end }) => end.getTime())));
    const rangeStart = new Date(first.getFullYear(), first.getMonth(), 1);
    const rangeEnd = new Date(last.getFullYear(), last.getMonth() + 1, 1);
    const position = (date: Date) => (date.getTime() - rangeStart.getTime()) / (rangeEnd.getTime() - rangeStart.getTime()) * 100;
    this.months = [];
    for (let month = rangeStart; month < rangeEnd; month = new Date(month.getFullYear(), month.getMonth() + 1, 1)) {
      this.months.push({ start: month, width: position(new Date(month.getFullYear(), month.getMonth() + 1, 1)) - position(month) });
    }
    this.todayLeft = position(today);
    this.rows = scheduled.map(({ challenge, start, end }) => ({
      challenge,
      status: today < start ? 'upcoming' : today > end ? 'ended' : 'running',
      left: position(start),
      width: position(end) - position(start)
    }));
    this.rows.filter(({ status }) => status !== 'upcoming').forEach(({ challenge }) =>
      this.challengesProgressService.groupTotals(challenge).subscribe(totals => this.totals[challenge._id] = totals)
    );
  }
}
