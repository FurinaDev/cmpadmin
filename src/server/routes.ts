import { Router, type NextFunction, type Request, type Response } from 'express';
import { verifyCsrf } from './middleware/auth.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createOrganizationRouter } from './routes/organizationRoutes.ts';
import { createTasksRouter } from './routes/tasksRoutes.ts';
import { createSecretariatRouter } from './routes/secretariatRoutes.ts';
import { createConnectRouter } from './routes/connectRoutes.ts';
import { createEnsembleRouter } from './routes/ensembleRoutes.ts';
import { createUnitModulesRouter } from './routes/unitModulesRoutes.ts';
import { createSharedRouter } from './routes/sharedRoutes.ts';
import { createInstitutionalSystemsRouter } from './routes/institutionalSystemsRoutes.ts';
import { createAutomationIntegrationsRouter } from './routes/automationIntegrationsRoutes.ts';
import { createCalendarDiagramsRouter } from './routes/calendarDiagramsRoutes.ts';
import { createFundingArtistAccessibilityRouter } from './routes/fundingArtistAccessibilityRoutes.ts';
import { createGraphEnterpriseRouter } from './routes/graphEnterpriseRoutes.ts';
import { createGoogleWorkspaceRouter } from './routes/googleWorkspaceRoutes.ts';
import { createTimelineRouter } from './routes/timelineRoutes.ts';
import { createJourneyRoadmapRouter } from './routes/journeyRoadmapRoutes.ts';
import { createCrossUnitRequestsRouter } from './routes/crossUnitRequestsRoutes.ts';
import { createBoardVotingRouter } from './routes/boardVotingRoutes.ts';
import { createUnifiedApprovalsRouter } from './routes/unifiedApprovalsRoutes.ts';
import { createStage10ExpansionRouter } from './routes/stage10ExpansionRoutes.ts';
import { createV4EcosystemRouter } from './routes/v4EcosystemRoutes.ts';
import { createV41OperationsRouter } from './routes/v41OperationsRoutes.ts';

export function createApiRouter(): Router {
  const router = Router();
  // Defense-in-depth CSRF verification for all cookie-authenticated state-changing requests
  router.use(verifyCsrf);

  router.use(createAuthRouter());
  router.use(createOrganizationRouter());
  router.use(createCalendarDiagramsRouter());
  router.use(createTasksRouter());
  router.use(createSecretariatRouter());
  router.use(createBoardVotingRouter());
  router.use(createUnifiedApprovalsRouter());
  router.use(createConnectRouter());
  router.use(createEnsembleRouter());
  router.use(createUnitModulesRouter());
  router.use(createCrossUnitRequestsRouter());
  router.use(createInstitutionalSystemsRouter());
  router.use(createAutomationIntegrationsRouter());
  router.use(createFundingArtistAccessibilityRouter());
  router.use(createGraphEnterpriseRouter());
  router.use(createGoogleWorkspaceRouter());
  router.use(createTimelineRouter());
  router.use(createJourneyRoadmapRouter());
  router.use(createStage10ExpansionRouter());
  router.use(createV4EcosystemRouter());
  router.use(createV41OperationsRouter());
  router.use(createSharedRouter());

  // Central async error handler for Express 4 API routes
  router.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const status = Number(err?.status || err?.statusCode || 500);
    const safeStatus = status >= 400 && status < 600 ? status : 500;
    if (safeStatus >= 500) {
      console.error('[CMP API Error]', err?.code || err?.name || 'Error', err?.message || err);
    }
    res.status(safeStatus).json({
      error:
        safeStatus >= 500
          ? 'Sunucu işlemi sırasında beklenmeyen bir hata oluştu. Lütfen tekrar deneyin.'
          : err?.message || 'İstek işlenemedi.',
    });
  });

  return router;
}
