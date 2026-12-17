import { TestBed } from '@angular/core/testing';
import { MarkdownRenderService } from '@shared/markdown/markdown-render.service';
import { ExamsQuestionListComponent } from './exams-question-list.component';

describe('ExamsQuestionListComponent', () => {
  const labelsFor = (...bodies: unknown[]) => {
    const component = new ExamsQuestionListComponent(TestBed.inject(MarkdownRenderService));
    component.questions = bodies.map(body => ({ body } as any));
    component.ngOnChanges({ questions: {} as any });
    return component.labels;
  };

  it('names a question by its last block, without the heading above it or the author\'s own number', () => {
    expect(labelsFor(
      '## Section 1. General Information\n### 1. Age',
      'Intro paragraph.\n\nHow many people\nlive in your house?\n\n![](photo.png)'
    )).toEqual([ 'Age', 'How many people live in your house?' ]);
  });

  it('names a question by the block that asks it when a note or list follows', () => {
    expect(labelsFor(
      'What do you think about your future?\n\n> Think five years ahead',
      '## Section 2\n\nWhich of these do you own?\n\n- Phone\n- Radio'
    )).toEqual([ 'What do you think about your future?', 'Which of these do you own?' ]);
  });

  it('shows markdown as its text and keeps literal symbols', () => {
    expect(labelsFor(
      'How many people live in your **household**?',
      'Fill in [the form](https://example.org) _today_',
      'What is C#, and what is 2*3?',
      '2.5 litres of water'
    )).toEqual([
      'How many people live in your household?',
      'Fill in the form today',
      'What is C#, and what is 2*3?',
      '2.5 litres of water'
    ]);
  });

  it('labels a question without a text body as empty', () => {
    expect(labelsFor({ text: 'old shape' }, undefined)).toEqual([ '', '' ]);
  });
});
