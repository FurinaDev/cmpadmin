import { Router, type NextFunction, type Request, type RequestHandler, type Response } from 'express';

function wrapHandler(handler: RequestHandler): RequestHandler {
  if (typeof handler !== 'function' || handler.length === 4) {
    return handler;
  }
  return function wrappedAsyncHandler(req: Request, res: Response, next: NextFunction) {
    try {
      const result: unknown = handler(req, res, next);
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        (result as Promise<unknown>).catch(next);
      }
    } catch (err) {
      next(err);
    }
  };
}

/**
 * Creates an Express 4 Router whose route methods automatically catch async promise rejections
 * and forward them to Express error handling middleware instead of hanging requests.
 */
export function createAsyncRouter(): Router {
  const router = Router();
  const methods = ['get', 'post', 'put', 'patch', 'delete', 'options', 'head'] as const;

  for (const method of methods) {
    const original = (router[method] as (...args: any[]) => Router).bind(router);
    (router as any)[method] = (path: any, ...handlers: RequestHandler[]) => {
      return original(path, ...handlers.map(wrapHandler));
    };
  }

  return router;
}
