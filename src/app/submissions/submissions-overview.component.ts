import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, EventEmitter, Input, OnChanges, Output } from '@angular/core';
import { MatButton } from '@angular/material/button';

import { appSourceLabel } from '@shared/android/app-source';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { PlanetLoadingSpinnerComponent } from '@shared/ui/planet-loading-spinner.component';

import { questionLabel } from '../exams/exams.utils';
import { submissionTeamId } from './submissions.service';
import { Count, QuestionAggregate, RatingAggregate, aggregateSurvey, percent } from './survey-aggregates';

interface Rating {
  index: number;
  label: string;
  answered: number;
  mean: number;
  width: number;
}

interface RatingScale {
  scaleMax: number;
  ratings: Rating[];
}

interface TopAnswers {
  index: number;
  title: string;
  answered: number;
  answers: (Count & { percent: number })[];
}

const maxAnswers = 3;

const countBy = (labels: string[]): Count[] => {
  const counts = new Map<string, number>();
  labels.forEach(label => counts.set(label, (counts.get(label) ?? 0) + 1));
  return [ ...counts ].map(([ label, count ]) => ({ label, count })).sort((a, b) => b.count - a.count);
};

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
  firstSubmitted: number;
  lastSubmitted: number;
  submitters = 0;
  withoutAccount = 0;
  teams = 0;
  withoutTeam = 0;
  sources: Count[] = [];
  ratingScales: RatingScale[] = [];
  topAnswers: TopAnswers[] = [];
  expandedScales = new Set<number>();
  showAllQuestions = false;

  constructor(private markdownRenderService: MarkdownRenderService) {}

  ngOnChanges() {
    this.summarizeSubmissions();
    const { questions } = aggregateSurvey(this.survey?.questions || [], this.submissions);
    this.ratingScales = this.scalesOf(questions);
    this.topAnswers = this.topAnswersOf(questions);
  }

  private summarizeSubmissions() {
    const times = this.submissions.map(submission => submission.lastUpdateTime).sort((a, b) => a - b);
    this.firstSubmitted = times[0];
    this.lastSubmitted = times.at(-1);
    const named = this.submissions.filter(submission => submission.user.name);
    this.submitters = new Set(named.map(({ user, source }) => `${user.name}@${source}`)).size;
    this.withoutAccount = this.submissions.length - named.length;
    const teamIds = this.submissions.map(submissionTeamId).filter(id => id);
    this.teams = new Set(teamIds).size;
    this.withoutTeam = this.submissions.length - teamIds.length;
    this.sources = countBy(this.submissions.map(appSourceLabel));
  }

  private label(index: number) {
    return `${index + 1}: ${questionLabel(this.markdownRenderService, this.survey.questions[index].body)}`;
  }

  private scalesOf(questions: QuestionAggregate[]): RatingScale[] {
    const rated = questions.filter((question): question is RatingAggregate => question.type === 'ratingScale' && question.mean !== null);
    const scales = [ ...new Set(rated.map(({ counts }) => counts.length)) ];
    return scales.map(scaleMax => ({
      scaleMax,
      ratings: rated.filter(({ counts }) => counts.length === scaleMax).map(({ index, answered, mean }) => ({
        index, label: this.label(index), answered, mean, width: percent(mean - 1, scaleMax - 1)
      })).sort((a, b) => a.mean - b.mean)
    }));
  }

  private topAnswersOf(questions: QuestionAggregate[]): TopAnswers[] {
    return questions
      .filter(({ type }) => type === 'select' || type === 'selectMultiple')
      .map(({ index, answered, counts }) => ({
        index,
        title: this.label(index),
        answered,
        answers: counts.filter(({ count }) => count > 0)
          .sort((a, b) => b.count - a.count)
          .slice(0, maxAnswers)
          .map(({ label, count }) => ({ label, count, percent: percent(count, answered) }))
      }))
      .filter(({ answers }) => answers.length > 0);
  }

}
