import { hasResourceFile } from '../resources/resources.utils';

export const stepHasExam = (step: any) => !!step?.exam?.questions?.length;

// myPlanet sends marks as '' and scores each such question as 1
export const questionMarks = ({ marks }: any) => marks === '' ? 1 : Number(marks);

// Judged against the test as the learner took it, so a later edit never takes a pass away
export const attemptPasses = ({ status, grade, parent: { questions, passingPercentage } }: any) => {
  // Planet's copy has no totalMarks, so the marks are summed. myPlanet sends the pass mark as '' and scores it as 100.
  const totalMarks = questions.reduce((total: number, question: any) => total + questionMarks(question), 0);
  const passMark = passingPercentage === '' ? 100 : passingPercentage ?? 100;
  // Compared without dividing: 29 / 50 * 100 is 57.99999999999999 and would miss a 58% pass mark
  return status === 'complete' && totalMarks > 0 && grade * 100 >= passMark * totalMarks;
};

// Only responses to this revision count, because openSubmission opens one of those (or a new one)
export const surveyButtonText = (responses: any[], parentId: string, rev: string): 'continue' | 'retake' | 'take' => {
  const current = responses.filter(response => response.parentId === parentId && response.parent._rev === rev);
  if (current.some(response => response.status !== 'pending')) {
    return 'retake';
  }
  return current.some(response => response.answers?.length > 0) ? 'continue' : 'take';
};

const stepPassed = (progress: any[], stepNum: number) => progress.some((p: any) => p.stepNum === stepNum && p.passed);

// Index of the first step whose test still has to be passed or attempted (-1 when none); every later step is locked behind it.
// Until the attempts are known, only tests that must be passed block.
export const blockingStepIndex = (course: any, progress: any[], attemptedTests: Set<string> | undefined) =>
  (course.steps || []).findIndex((step: any, index: number) =>
    stepHasExam(step) && !stepPassed(progress || [], index + 1) &&
    (step.passingRequired || (!!attemptedTests && !attemptedTests.has(`${step.exam._id}@${course._id}`)))
  );

// A step can have several progress docs; a passed one wins
export const stepProgress = (progress: any[], stepNum: number) =>
  (progress || []).find((p: any) => p.stepNum === stepNum && p.passed) || (progress || []).find((p: any) => p.stepNum === stepNum);

export const openableResources = (step: any, library: Map<string, any>) => {
  const resources = step.resources.map((resource: any) => library.get(resource._id)).filter((resource: any) => hasResourceFile(resource));
  return { resources, unavailableResources: step.resources.length - resources.length };
};

export const stepLocked = (course: any, progress: any[], attemptedTests: Set<string> | undefined, stepIndex: number) => {
  const blocking = blockingStepIndex(course, progress, attemptedTests);
  return blocking > -1 && stepIndex > blocking;
};
