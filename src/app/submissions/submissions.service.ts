import { Inject, Injectable, LOCALE_ID } from '@angular/core';
import { formatDate as formatLocaleDate } from '@angular/common';
import { Observable, Subject, of, firstValueFrom, forkJoin, lastValueFrom } from 'rxjs';
import { filter, finalize, map, switchMap, tap } from 'rxjs/operators';
import type { ChartConfiguration } from 'chart.js';

import { findDocuments } from '@shared/database/mango-queries';
import { appSourceLabel } from '@shared/android/app-source';
import { CouchService } from '@shared/database/couchdb.service';
import { StateService } from '@shared/state.service';
import { UserService } from '@shared/auth/user.service';
import { ageFromUser, dedupeShelfReduce, normalizeMarkdownWhitespace, toProperCase } from '@shared/utils';
import { PlanetMessageService } from '@shared/ui/planet-message.service';
import { DialogsLoadingService } from '@shared/dialogs/dialogs-loading.service';
import { DialogFormValueMap } from '@shared/dialogs/dialogs-form.service';
import { AiChatService } from '@shared/ai/ai-chat.service';
import { surveyAnalysisPrompt } from '@shared/ai/ai-prompts.constants';
import { loadChart, createChartCanvas, renderNoDataPlaceholder, chartColors } from '@shared/charts/chart.utils';
import { PdfService } from '@shared/export/pdf.service';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { getGenderLabel } from '@shared/demographics/gender.constants';

import { CoursesService } from '../courses/courses.service';
import { attemptPasses, questionMarks } from '../courses/courses.utils';
import { ManagerService } from '../manager-dashboard/manager.service';
import { attachNamesToPlanets, codeToPlanetName, fullLabel } from '../manager-dashboard/reports/reports.utils';
import { environment } from '../../environments/environment';
import { ChoiceAggregate, RatingAggregate, aggregateSurvey, isChartable, percent } from './survey-aggregates';

export interface SurveyPdfOptions extends DialogFormValueMap {
  includeCharts: boolean;
  includeResponses: boolean;
  includeAnalysis: boolean;
}

export const submissionTeamId = (submission): string | null => submission.team?._id ?? submission.parent?.teamId ?? null;

@Injectable({
  providedIn: 'root'
})
export class SubmissionsService {

  // Currently there are separate observables for the single submission for a specific exam
  // and an array of submissions for the list of submissions
  private submissionsUpdated = new Subject<any[]>();
  submissionsUpdated$ = this.submissionsUpdated.asObservable();
  submissions = [];
  submission: any;
  private submissionUpdated = new Subject<any>();
  submissionUpdated$ = this.submissionUpdated.asObservable();
  submissionAttempts = 0;
  private readonly imageHost = `${environment.couchAddress}/`;

  constructor(
    private couchService: CouchService,
    private stateService: StateService,
    private courseService: CoursesService,
    private userService: UserService,
    private planetMessageService: PlanetMessageService,
    private dialogsLoadingService: DialogsLoadingService,
    private managerService: ManagerService,
    private chatService: AiChatService,
    private pdfService: PdfService,
    private markdownRenderer: MarkdownRenderService,
    @Inject(LOCALE_ID) private localeId: string
  ) { }

  updateSubmissions({ query, opts = {}, onlyBest, surveyId, type, fields }: {
    onlyBest?: boolean; opts?: any; query?: any; surveyId?: string; type?: 'exam' | 'survey'; fields?: string[];
  } = {}) {
    const submissionsObs = surveyId && type
      ? this.getSubmissionsIncludingDerived(surveyId, type, 'complete', fields)
      : this.getSubmissions(query, opts);

    submissionsObs.subscribe((submissions: any) => {
      this.submissions = onlyBest ? this.filterBestSubmissions(submissions) : submissions;
      this.submissionsUpdated.next(this.submissions);
    }, (err) => console.log(err));
  }

  getSubmissions(query: any = findDocuments({}), opts: any = {}) {
    return this.couchService.findAll('submissions', query, opts);
  }

  setSubmission(id: string) {
    this.submission = this.submissions.find((submission) => submission._id === id);
  }

  private newSubmission({ parentId, parent, user, type, team }: { parentId, parent, user, type, team? }) {
    this.submission = this.createNewSubmission({ parentId, parent, user, type, team });
  }

  private createNewSubmission({ parentId, parent, user, type, sender, team }: { parentId, parent, user, type, sender?, team? }) {
    const date = this.couchService.datePlaceholder;
    const times = { startTime: date, lastUpdateTime: date };
    const configuration = this.stateService.configuration;
    return { parentId, parent, user, type, answers: [], grade: 0, status: 'pending', sender, team,
      ...this.submissionSource(configuration, user), ...times };
  }

  private submissionSource(configuration, user) {
    if (user.planetCode !== undefined && configuration.code !== user.planetCode) {
      return { source: user.planetCode, parentCode: configuration.code };
    }
    return { source: configuration.code, parentCode: configuration.parentCode };
  }

  openSubmission({ parentId = '', parent = '', user = { name: '' }, type = '', submissionId = '', status = 'pending', team }: any) {
    // A test's attempts count across its edits, leaving out uploads with no copy of its questions;
    // a survey response stays tied to the questions it answered
    const selector = submissionId ? { _id: submissionId } : {
      parentId, 'user.name': user.name,
      ...(type === 'survey' ? { 'parent._rev': parent._rev } : { 'parent.questions': { $type: 'array' } })
    };
    const obs = user.name || submissionId ? this.couchService.findAll('submissions', findDocuments(selector)) : of([]);
    obs.subscribe((docs: any[]) => {
      const attempts = docs.filter((submission: any) => submission.status !== 'pending').length;
      const passed = type === 'exam' && docs.some(attemptPasses);
      // Answers saved against an older revision may not line up with the current questions, so that attempt starts over
      this.submission = docs.find(submission => type === 'survey' ||
        (submission.status === status && (submissionId || submission.parent._rev === parent._rev)));
      if (this.submission === undefined) {
        this.newSubmission({ parentId, parent, user, type, team });
      }
      this.submissionAttempts = attempts;
      this.submissionUpdated.next({ submission: this.submission, attempts, passed });
    });
  }

  startNewSubmission({ parentId, parent, user, type, team }: { parentId, parent, user, type, team? }) {
    this.newSubmission({ parentId, parent, user, type, team });
    this.submissionAttempts = 0;
    this.submissionUpdated.next({ submission: this.submission, attempts: 0 });
  }

  submitAnswer(answer, correct: boolean, index: number, isFinish = false) {
    const submission = { ...this.submission, answers: [ ...this.submission.answers ], lastUpdateTime: this.couchService.datePlaceholder };
    const oldAnswer = submission.answers[index];
    submission.answers[index] = this.newAnswer(answer, oldAnswer, correct);
    const nextQuestion = this.nextQuestion(submission, index, 'passed', isFinish);
    if (correct !== undefined) {
      this.updateGrade(submission, correct ? 1 : 0, index);
    }
    return this.updateSubmission(submission, this.submission.type === 'exam', nextQuestion);
  }

  newAnswer(answer, oldAnswer, correct) {
    return ({
      value: correct === false ? '' : answer,
      mistakes: (oldAnswer ? oldAnswer.mistakes : 0) + (correct === false ? 1 : 0),
      passed: correct !== false && this.validAnswer(answer)
    });
  }

  submitGrade(grade, index: number, comment) {
    const regrading = this.submission.status === 'complete';
    const submission = { ...this.submission, answers: [ ...this.submission.answers ], gradeTime: this.couchService.datePlaceholder };
    // A copy, so a failed save doesn't count as saved
    submission.answers[index] = { ...submission.answers[index] };
    this.updateGrade(submission, grade, index, comment);
    const nextQuestion = regrading && index + 1 < submission.parent.questions.length ?
      index + 1 :
      this.nextQuestion(submission, index, 'grade');
    return this.updateSubmission(submission, false, nextQuestion);
  }

  nextQuestion(submission, index, field, isFinish = true) {
    const inOrder = index + 1 < submission.parent.questions.length ? index + 1 : undefined;
    if (this.shouldCloseSubmission(submission, field)) {
      return isFinish ? -1 : inOrder ?? index;
    }
    return inOrder ?? this.findNextQuestion(submission, 0, field);
  }

  updateGrade(submission, grade, index, comment?) {
    submission.answers[index].grade = grade;
    submission.answers[index].gradeComment = comment;
    submission.grade = this.calcTotalGrade(submission);
  }

  updateStatus(submission: any) {
    if (submission.type === 'exam' && submission.answers.findIndex(ans => ans.grade === undefined) > -1) {
      return 'requires grading';
    }
    return 'complete';
  }

  private updateStepProgress(submission: any) {
    const [ examId, courseId ] = submission.parentId.split('@');
    this.couchService.get('courses/' + courseId).subscribe((course: any) => {
      const stepNum = course.steps.findIndex((step: any) => step.exam?._id === examId) + 1;
      // A test removed from its step before the attempt was graded has no step left to record
      if (stepNum > 0) {
        this.courseService.updateProgress({ courseId, stepNum, passed: attemptPasses(submission) }, submission.user._id);
      }
    }, error => console.log(error));
  }

  calcTotalGrade(submission: any) {
    return submission.answers.reduce((total: number, answer: any, index: number) =>
      total + (questionMarks(submission.parent.questions[index]) * (answer && answer.grade || 0)), 0);
  }

  updateSubmission(submission: any, takingExam: boolean, nextQuestion: number) {
    submission.status = nextQuestion === -1 ? this.updateStatus(submission) : submission.status;
    return this.couchService.updateDocument('submissions', submission).pipe(map((res) => {
      if (submission.type === 'exam' && submission.status === 'complete') {
        this.updateStepProgress(submission);
      }
      let attempts = this.submissionAttempts;
      if (submission.status === 'complete' && takingExam) {
        attempts += 1;
        this.newSubmission(submission);
      } else {
        this.submission = { ...submission, _id: res.id, _rev: res.rev };
      }
      this.submissionUpdated.next({ submission: this.submission, attempts });
      return { submission, nextQuestion };
    }));
  }

  filterBestSubmissions(submissions) {
    return submissions.filter(s => s.type !== 'photo').reduce((subs, submission) => {
      const userSubmissionIndex = subs.findIndex((s) => s.user._id === submission.user._id && s.parentId === submission.parentId);
      if (userSubmissionIndex !== -1) {
        const oldSubmission = subs[userSubmissionIndex];
        subs[userSubmissionIndex] = this.calcTotalGrade(submission) > this.calcTotalGrade(oldSubmission) ?
          submission : oldSubmission;
      } else {
        subs.push(submission);
      }
      return subs;
    }, []);
  }

  sendSubmissionRequests(users: any[], { parentId, parent }, team?: { _id: string, name: string, type: string }) {
    const queryOr = team ? [{ 'team._id': team._id }] : users.map((user: any) => ({ 'user._id': user._id, source: user.planetCode }));

    return this.couchService.post('submissions/_find', findDocuments({
      parentId,
      parent: { _rev: parent._rev },
      $or: queryOr
    })).pipe(
      switchMap((submissions: any) => {
        const sender = this.userService.get().name;

        if (team) {
          const teamSubmissionExists = submissions.docs.some((s: any) => s.team?._id === team._id && s.parent._rev === parent._rev);
          if (teamSubmissionExists) {
            return of({});
          }
          return this.couchService.bulkDocs('submissions', [
            this.createNewSubmission({ user: {}, parentId, parent, type: 'survey', sender, team })
          ]);
        }

        const newSubmissionUsers = users.filter((user: any) =>
          submissions.docs.findIndex((s: any) => (s.user._id === user._id && s.parent._rev === parent._rev)) === -1
        );
        return this.couchService.bulkDocs('submissions',
          newSubmissionUsers.map((user) => this.createNewSubmission({ user, parentId, parent, type: 'survey', sender }))
        );
      })
    );
  }

  submissionName(user) {
    return user.name || ((user.firstName || '') + ' ' + (user.lastName || '')).trim();
  }

  shouldCloseSubmission(submission, field) {
    return submission.answers.filter(answer => answer && this.validAnswer(answer[field])).length >= submission.parent.questions.length;
  }

  findNextQuestion(submission, index, field) {
    if (index >= submission.parent.questions.length) {
      return this.findNextQuestion(submission, 0, field);
    }
    return submission.answers[index] && this.validAnswer(submission.answers[index][field]) ?
      this.findNextQuestion(submission, index + 1, field) : index;
  }

  validAnswer(field) {
    return field !== undefined && field !== false && field !== '' && field !== null;
  }

  sendSubmissionNotification(isRecorded: boolean, isUpdated: boolean = false) {
    const data = {
      message: $localize`<b>${this.userService.get().name}</b> has
        ${isUpdated ? 'updated' : isRecorded ? 'recorded' : 'completed'} the survey <b>${this.submission.parent.name}</b>`,
      link: '/myDashboard/submissions/exam',
      linkParams: { submissionId: this.submission._id, questionNum: 1, status: 'complete', mode: 'view' },
      type: 'survey',
      priority: 1,
      status: 'unread',
      time: this.couchService.datePlaceholder
    };
    const docs = [ this.submission.parent.createdBy, this.submission.sender ].reduce(dedupeShelfReduce, [])
      .filter(name => name !== undefined && name !== this.userService.get().name)
      .map(name => ({ ...data, user: 'org.couchdb.user:' + name }));
    if (docs.length > 0) {
      this.couchService.bulkDocs('notifications', docs).subscribe((res) => console.log(res));
    }
  }

  getSubmissionsIncludingDerived(surveyId: string, type: 'exam' | 'survey', statusFilter: string, fields?: string[]): Observable<any[]> {
    return this.couchService.findAll('exams', findDocuments({ sourceSurveyId: surveyId }, [ '_id' ])).pipe(
      // One query per survey copy: Mango can't build an index range from $in
      switchMap((teamSurveys: any[]) => forkJoin([ surveyId, ...teamSurveys.map(ts => ts._id) ].map(id =>
        this.getSubmissions(findDocuments({ 'parent._id': id, type, status: statusFilter }, fields))
      ))),
      map(submissionLists => submissionLists.flat())
    );
  }

  private notAvailable() {
    return $localize`N/A`;
  }

  private localizedGroupType(type?: string) {
    switch (type) {
      case 'team':
        return $localize`Team`;
      case 'enterprise':
        return $localize`Enterprise`;
      case 'services':
        return $localize`Services`;
      default:
        return type ? toProperCase(type) : '';
    }
  }

  private groupName(submission, teamNames: Map<string, string>) {
    return submission.team?.name || teamNames.get(submissionTeamId(submission)) || '';
  }

  surveyTable(survey, submissions: any[], teamNames: Map<string, string>): { columns: string[], rows: Array<Record<string, any>> } {
    const columns = [
      $localize`Submitted by`,
      $localize`Submitted by: gender`,
      $localize`Submitted by: age`,
      $localize`Planet`,
      $localize`Source`,
      $localize`Date`,
      $localize`Group`,
      $localize`Group Type`,
      ...survey.questions.map((question, index) =>
        `${index + 1}: ${this.markdownRenderer.toPlainText(question.body).replace(/\s+/g, ' ')}`
      )
    ];
    const rows = submissions.map(submission => {
      const values = [
        this.submissionName(submission.user),
        getGenderLabel(submission.user.gender),
        ageFromUser(submission.lastUpdateTime, submission.user) ?? this.notAvailable(),
        submission.source,
        appSourceLabel(submission),
        formatLocaleDate(submission.lastUpdateTime, 'yyyy-MM-dd HH:mm', this.localeId),
        this.groupName(submission, teamNames) || this.notAvailable(),
        this.localizedGroupType(submission.team?.type) || this.notAvailable(),
        ...survey.questions.map((_, index) => this.markdownRenderer.toPlainText(this.getAnswerText(submission.answers, index)))
      ];
      return Object.fromEntries(columns.map((column, index) => [ column, values[index] ]));
    });
    return { columns, rows };
  }

  getAnswerText(answers: any[], index: number) {
    const answer = answers[index]?.value;
    return answer && (
      Array.isArray(answer) ? answer.reduce((ans, v) => ans + v.text + ',', '').slice(0, -1) : answer.text || answer
    );
  }

  getPDFAnswerText(survey, submission, index: number) {
    const answerText = this.getAnswerText(submission.answers, index) ?? '';
    return survey.questions[index].type !== 'textarea' ? `<pre>${answerText}</pre>` : answerText;
  }

  setHeader(docContent, name) {
    docContent.push({
      text: name,
      style: 'header',
      margin: [ 0, 10, 0, 10 ],
      pageBreak: 'before'
    });
  }

  async buildChartSection(exam, updatedSubmissions, docContent) {
    this.setHeader(docContent, $localize`Charts`);
    const chartImage = (aggregate: ChoiceAggregate | RatingAggregate, data: number[]) => this.generateChartImage({
      labels: aggregate.counts.map(({ label }) => label),
      data,
      responseCounts: aggregate.counts.map(({ count }) => count),
      chartType: aggregate.type === 'select' ? 'pie' : 'bar',
      isRatingScale: aggregate.type === 'ratingScale'
    });
    let pageBreak = {};
    for (const aggregate of aggregateSurvey(exam.questions, updatedSubmissions).questions.filter(isChartable)) {
      const questionNumber = aggregate.index + 1;
      const body = this.markdownRenderer.render(normalizeMarkdownWhitespace(exam.questions[aggregate.index].body), this.imageHost);
      docContent.push({ ...pageBreak, html: `<strong>${$localize`Question `} ${questionNumber}:</strong> ${body}` });
      const counts = aggregate.counts.map(({ count }) => count);
      if (aggregate.type === 'selectMultiple') {
        const { answered, selections } = aggregate;
        const barImg = await chartImage(aggregate, counts.map(count => percent(count, answered)));
        const tableData = [
          [
            $localize`Option`, $localize`Responses`, $localize`% of Responses*`, $localize`Selections count`, $localize`% of All Selections`
          ],
          ...aggregate.counts.map(({ label, count }) => [
            label,
            `${count} / ${answered}`,
            `${percent(count, answered)}%`,
            `${count} / ${selections}`,
            `${percent(count, selections)}%`
          ])
        ];

        docContent.push({
          stack: [
            { image: barImg, width: 250, alignment: 'center', margin: [ 0, 10, 0, 10 ] },
            { text: $localize`Selection Breakdown`, style: 'chartTitle', margin: [ 0, 15, 0, 5 ] },
            { text: $localize`Answered by ${answered} of ${updatedSubmissions.length}` },
            { text: $localize`Total selections: ${selections}`, margin: [ 0, 5, 0, 10 ] },
            {
              table: {
                headerRows: 1,
                widths: [ '*', 'auto', 'auto', 'auto', 'auto' ],
                body: tableData
              },
              layout: 'lightHorizontalLines',
              margin: [ 0, 5, 0, 10 ]
            },
            { text: $localize`*Percentage of responses that selected the choice. Each response may select multiple options` },
          ],
          alignment: 'center'
        });
      } else if (aggregate.type === 'ratingScale') {
        const ratingScaleImg = await chartImage(aggregate, counts);
        docContent.push({
          stack: [
            { image: ratingScaleImg, width: 300, alignment: 'center', margin: [ 0, 10, 0, 10 ] },
            { text: $localize`Answered by ${aggregate.answered} of ${updatedSubmissions.length}`, alignment: 'center' },
            { text: $localize`The Score: ${aggregate.mean ?? 0}`, alignment: 'center', margin: [ 0, 5, 0, 0 ] }
          ],
          alignment: 'center'
        });
      } else {
        const pieImg = await chartImage(aggregate, counts);
        docContent.push({ image: pieImg, width: 250, alignment: 'center', margin: [ 0, 10, 0, 10 ] });
      }
      pageBreak = { pageBreak: 'before' };
    }
  }

  async buildAnalysisSection(exam, updatedSubmissions, docContent) {
    const analysisPayload = await this.analyseResponses(exam, updatedSubmissions);
    this.setHeader(docContent, $localize`AI Analysis`);
    docContent.push({
      html: this.markdownRenderer.render(normalizeMarkdownWhitespace(analysisPayload.chat), '', 'chat'),
      margin: [ 0, 10, 0, 10 ]
    });
  }

  async exportSurveyPdf(
    survey, submissions: any[], { includeCharts, includeResponses, includeAnalysis }: SurveyPdfOptions, filterLabel: string,
    teamNames: Map<string, string>
  ) {
    try {
      const docContent: any[] = [
        { text: survey.name, style: 'title', margin: [ 0, 10, 0, 10 ] },
        { markdown: survey.description || '' },
        { text: '\n' },
        { text: $localize`Number of Submissions: ${submissions.length}`, alignment: 'center' },
        ...(filterLabel ? [ { text: $localize`Filtered by: ${filterLabel}`, alignment: 'center' } ] : [])
      ];
      if (includeCharts) {
        await this.buildChartSection(survey, submissions, docContent);
      }
      if (includeAnalysis) {
        await this.buildAnalysisSection(survey, submissions, docContent);
      }
      if (includeResponses) {
        const planets = attachNamesToPlanets(await firstValueFrom(this.managerService.getChildPlanets(true)));
        docContent.push(...submissions.map((submission, index) => ({
          html: this.responseHtml(survey, submission, index, planets, teamNames),
          pageBreak: 'before'
        })));
      }
      await this.pdfService.download({
        content: docContent,
        styles: {
          title: {
            fontSize: 24,
            bold: true,
            alignment: 'center',
          },
          header: {
            fontSize: 20,
            bold: true
          },
          chartTitle: {
            fontSize: 12,
            bold: true,
            alignment: 'center'
          }
        }
      }, `${$localize`Survey`} - ${survey.name}.pdf`);
    } catch {
      this.planetMessageService.showAlert($localize`Error exporting PDF`);
    } finally {
      this.dialogsLoadingService.stop();
    }
  }

  responseHtml(survey, submission, index: number, planets: any[], teamNames: Map<string, string>) {
    return this.responseHeader(submission, index, planets, teamNames) +
      survey.questions.map((question, questionIndex) =>
        this.responseText(question.body, 'left', `<div><strong>${questionIndex + 1}:</strong></div>`) +
        this.responseText(this.getPDFAnswerText(survey, submission, questionIndex), 'right')
      ).join('  \n');
  }

  private responseHeader(submission, index: number, planets: any[], teamNames: Map<string, string>): string {
    const submitter = [
      getGenderLabel(submission.user.gender, { fallback: '' }),
      ageFromUser(submission.lastUpdateTime, submission.user)
    ].filter(detail => detail !== '' && detail !== null).join(', ');
    const teamName = this.groupName(submission, teamNames);
    const teamInfo = teamName ? `<strong>${this.localizedGroupType(submission.team?.type) || $localize`Group`}</strong>: ${teamName}` : '';
    return [
      `<h3>${$localize`Submission`} ${index + 1}</h3>`,
      '<ul>',
      `<li><strong>${$localize`Planet:`}</strong> ${codeToPlanetName(submission.source, this.stateService.configuration, planets)}</li>`,
      `<li><strong>${$localize`Source:`}</strong> ${appSourceLabel(submission)}</li>`,
      `<li><strong>${$localize`Date:`}</strong> ${fullLabel(submission.lastUpdateTime, this.localeId)}</li>`,
      teamInfo ? `<li>${teamInfo}</li>` : '',
      `<li><strong>${$localize`Submitted by:`}</strong> ${this.submissionName(submission.user)}${submitter ? ` (${submitter})` : ''}</li>`,
      '</ul>',
      '<hr>'
    ].filter(Boolean).join('\n');
  }

  private responseText(text, alignment: 'left' | 'right', heading = '') {
    const renderedText = this.markdownRenderer.render(normalizeMarkdownWhitespace(text), this.imageHost);
    return `<div class="markdown-align-${alignment}">${heading}${renderedText}</div>`;
  }

  async generateChartImage(data: any): Promise<string> {
    const isBar = data.chartType === 'bar';
    const isRatingScale = data.isRatingScale || false;
    const { Chart } = await loadChart(isBar
      ? [ 'BarController', 'BarElement', 'LinearScale', 'CategoryScale', 'Legend', 'Tooltip', 'Title' ]
      : [ 'DoughnutController', 'ArcElement', 'Legend', 'Tooltip', 'Title' ]
    );
    const { canvas, ctx } = createChartCanvas(300, 400);

    if (!ctx) {
      return '';
    }
    const hasData = Array.isArray(data.data) && data.data.some((value: number) => Number(value) > 0);

    if (!hasData) {
      return renderNoDataPlaceholder(ctx, canvas, $localize`No data available`);
    }

    const maxCount = Math.max(...data.data);
    const axisTitleFont = { size: 12, weight: 'bold' as const };
    const xAxisText = isRatingScale ? $localize`Rating` : $localize`Choice`;
    const yAxisText = isRatingScale ? $localize`Number of responses` : $localize`% of responses`;
    const backgroundColor = chartColors(data.labels.length);
    const chartConfig: ChartConfiguration<'bar' | 'doughnut', number[], string> = {
      type: isBar ? 'bar' : 'doughnut',
      data: {
        labels: data.labels,
        datasets: [ {
          data: data.data,
          backgroundColor
        } ]
      },
      options: {
        responsive: false,
        maintainAspectRatio: false,
        indexAxis: 'x',
        plugins: {
          legend: {
            display: !isBar,
            labels: {
              boxWidth: 50,
              boxHeight: 20
            }
          }
        },
        scales: isBar ? {
          x: {
            type: 'category',
            title: { display: true, text: xAxisText, font: axisTitleFont }
          },
          y: {
            type: 'linear',
            beginAtZero: true,
            max: isRatingScale ? maxCount > 0 ? Math.ceil(maxCount / 10) * 10 : 10 : 100,
            ticks: { precision: 0 },
            title: { display: true, text: yAxisText, font: axisTitleFont }
          }
        } : {},
        animation: false
      }
    };

    const chart = new Chart<'bar' | 'doughnut', number[], string>(ctx, chartConfig);
    try {
      chart.update();

      ctx.fillStyle = '#000000';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '12px sans-serif';

      if (isBar && data.responseCounts) {
        chart.getDatasetMeta(0).data.forEach((bar, index) => {
          const count = data.responseCounts[index];
          if (count > 0) {
            ctx.fillText(`${count}`, bar.x, bar.y - 6);
          }
        });
      } else {
        const total = data.data.reduce((sum, val) => sum + val, 0);
        chart.getDatasetMeta(0).data.forEach((element, index) => {
          const count = data.data[index];
          const percentage = total > 0 ? ((count / total) * 100).toFixed(1) : '0';
          if (count > 0) {
            const pos = element.tooltipPosition();
            ctx.fillText(`${count} (${percentage}%)`, pos.x, pos.y);
          }
        });
      }

      return chart.toBase64Image();
    } finally {
      chart.destroy();
    }
  }

  async analyseResponses(exam: any, submissions: any) {
    const getResponse = (answer, type) => {
      let result;
      switch (type) {
        case 'select':
          result = answer.value.text;
          break;
        case 'selectMultiple':
          result = answer.value.map(item => item.text).join(', ');
          break;
        case 'ratingScale':
          result = `Rating: ${answer.value} (on 1-9 scale)`;
          break;
        default:
          result = answer.value;
      }
      return result;
    };

    const payload = exam.questions.map((question, questionIndex) => {
      const responses = submissions.map(submission => ({
        response: getResponse(submission.answers[questionIndex], question.type)
      }));

      const payloadItem = {
        question: `Question ${questionIndex + 1} - ${question.body}`,
        type: question.type,
        choices: question.choices,
        responses
      };

      return payloadItem;
    });

    let response;
    try {
      const payloadString = JSON.stringify(payload, null, 2);
      const status = this.dialogsLoadingService.status;
      const final = await lastValueFrom(this.chatService.streamPrompt({
        content: surveyAnalysisPrompt(exam.type, exam.name, exam.description, payloadString),
        save: false
      }).pipe(
        tap(message => status.set(message.type === 'thinking' ? $localize`AI is thinking...` : $localize`AI is writing...`)),
        finalize(() => status.set(null)),
        filter(message => message.type === 'final')
      ));
      response = { chat: final.completionText };

      this.planetMessageService.showMessage($localize`AI analysis completed successfully.`);
    } catch (error) {
      const message = $localize`Error analyzing responses: ${error.message}`;
      this.planetMessageService.showAlert(message);
      response = { chat: message };
    }
    return response;
  }
}
