import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { MatButton } from '@angular/material/button';

import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { SurveyOverview, surveyOverview } from './survey-overview';

@Component({
  selector: 'planet-submissions-overview',
  templateUrl: './submissions-overview.component.html',
  styleUrls: [ './submissions-overview.component.scss' ],
  imports: [ DatePipe, DecimalPipe, MatButton, PlanetLoadingSpinnerComponent ]
})
export class SubmissionsOverviewComponent implements OnChanges {

  @Input() survey: any;
  @Input() submissions: any[] = [];
  @Output() questionClick = new EventEmitter<number>();
  readonly shownRatings = 5;
  readonly shownQuestions = 8;
  overview: SurveyOverview;
  expandedScales = new Set<number>();
  showAllQuestions = false;

  constructor(private markdownRenderService: MarkdownRenderService) {}

  ngOnChanges() {
    this.overview = surveyOverview(this.survey?.questions || [], this.submissions, this.markdownRenderService);
  }

}
