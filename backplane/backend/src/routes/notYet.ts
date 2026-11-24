import express from 'express';

/** Answers every request on a route group that hasn't moved to the database yet. Removed when the last group moves. */
export function notYet(router: express.Router = express.Router()): express.Router {
  router.use((_req, res) => {
    res.status(503).json({ success: false, error: 'NOT_AVAILABLE_YET', message: 'This action is not available yet in the new version of BackPlane.' });
  });
  return router;
}
