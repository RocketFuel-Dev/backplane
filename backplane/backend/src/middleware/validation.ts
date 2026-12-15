import { Request, Response, NextFunction } from 'express';
import { z, ZodSchema } from 'zod';
import { AppError } from './errorHandlers';

/** A POST or PUT must send JSON. */
export const requestValidation = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  // Skip validation for GET requests and health check
  if (req.method === 'GET' || req.path === '/health' || req.path === '/') {
    return next();
  }
  
  // Validate content-type for POST/PUT requests
  if (['POST', 'PUT'].includes(req.method)) {
    const contentType = req.headers['content-type'];
    if (!contentType || !contentType.includes('application/json')) {
      throw new AppError('Content-Type must be application/json', 415);
    }
  }
  
  next();
};

/** Parses the request's body, params and query with the given schemas; a mismatch is a 400. */
export const validateSchema = (schema: {
  body?: ZodSchema;
  params?: ZodSchema;
  query?: ZodSchema;
}) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    try {
      // Validate request body
      if (schema.body && req.body) {
        req.body = schema.body.parse(req.body);
      }
      
      // Validate request params
      if (schema.params) {
        req.params = schema.params.parse(req.params) as Request['params'];
      }
      
      // Validate query parameters
      if (schema.query) {
        req.query = schema.query.parse(req.query) as Request['query'];
      }
      
      next();
    } catch (error) {
      next(error);
    }
  };
};

/** The list filters and paging of GET /api/sites and GET /api/fibers. */
export const validateSearch = validateSchema({
  query: z.object({
    q: z.string().optional(),
    status: z.enum(['pending', 'active', 'maintenance', 'decommissioned']).optional(),
    location: z.string().optional(),
    provider: z.string().optional(),
    type: z.enum(['dia', 'wave', 'dzx', 'management_oob']).optional(),
    deviceModel: z.string().optional(),
    page: z.string().optional().transform(val => val ? parseInt(val, 10) : 1),
    pageSize: z.string().optional().transform(val => val ? parseInt(val, 10) : 50),
    sort: z.string().optional(),
    order: z.enum(['asc', 'desc']).optional().default('asc'),
  }),
});

/** The DIA check's body (POST /api/sites/:id/dia-config/validate). */
export const validateDIAConfigValidation = validateSchema({
  params: z.object({ id: z.string().min(1, 'ID is required') }),
  body: z.object({
    ipAddress: z.string().optional(),
    gateway: z.string().optional(),
    provider: z.string().optional(),
    circuitId: z.string().optional(),
    accessControl: z.boolean().optional(),
    dnsServers: z.array(z.object({
      ip: z.string(),
      hostname: z.string(),
    })).optional(),
    extraPrefixes: z.array(z.object({
      prefix: z.string(),
      next_hop: z.string(),
      description: z.string().optional(),
      vlan: z.number().int(),
    })).optional(),
  }),
});
