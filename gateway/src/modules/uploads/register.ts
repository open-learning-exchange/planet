import { NextFunction, Request, Response, Router } from 'express';

import { uploadStore } from './services/upload.service';

export function registerUploadRoutes(app: Router, dir: string) {
  const uploads = uploadStore(dir);

  app.post('/uploads', (req: Request, res: Response, next: NextFunction) => {
    uploads.create(req, res).catch(next);
  });

  app.get('/uploads/:id', (req: Request<{ id: string }>, res: Response) => {
    uploads.position(req, res);
  });

  app.patch('/uploads/:id', (req: Request<{ id: string }>, res: Response, next: NextFunction) => {
    uploads.append(req, res).catch(next);
  });
}
