import { NextFunction, Request, Response, Router } from 'express';

import { getSurveyAnalysis, startSurveyAnalysis } from './services/analysis.service';

export function registerSurveyRoutes(app: Router) {
  app.get('/surveys/:surveyId/analysis', (req: Request<{ surveyId: string }>, res: Response, next: NextFunction) => {
    getSurveyAnalysis(req.params.surveyId, req.query.filter, res.locals.session).then((analysis) => res.json(analysis), next);
  });
  app.post('/surveys/:surveyId/analysis', (req: Request<{ surveyId: string }>, res: Response, next: NextFunction) => {
    startSurveyAnalysis(req.params.surveyId, req.body ?? {}, res.locals.session)
      .then((analysis) => res.status(202).json(analysis), next);
  });
}
