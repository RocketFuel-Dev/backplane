import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { CanonicalError } from '../canonical/store';

export interface ApiError extends Error {
  statusCode?: number;
  details?: any;
}

/**
 * Custom error class for API errors
 */
export class AppError extends Error {
  public statusCode: number;
  public details?: any;

  constructor(message: string, statusCode = 500, details?: any) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.details = details;
    
    // Maintain proper stack trace
    Error.captureStackTrace(this, this.constructor);
  }
}

/**
 * Create a standardized error response
 */
function createErrorResponse(error: any, req: Request) {
  const isDevelopment = process.env.NODE_ENV === 'development';
  
  // Handle Zod validation errors
  if (error instanceof ZodError) {
    return {
      success: false,
      error: 'Validation Error',
      message: 'Invalid request data',
      details: isDevelopment ? {
        issues: error.issues,
        path: req.path,
      } : undefined,
      statusCode: 400,
    };
  }
  
  // Rule violations and edit conflicts from the data store (e.g. STALE_REVISION → 409)
  if (error instanceof CanonicalError) {
    return { success: false, error: error.code, code: error.code, message: error.message, statusCode: error.status };
  }

  // SQLite busy/locked
  if (error && (error.errcode === 5 || error.errcode === 6)) {
    return { success: false, error: 'DATABASE_BUSY', code: 'DATABASE_BUSY', message: 'The database is busy; try again', statusCode: 409 };
  }

  // Handle custom AppError
  if (error instanceof AppError) {
    return {
      success: false,
      error: error.name,
      message: error.message,
      details: isDevelopment ? error.details : undefined,
      statusCode: error.statusCode,
    };
  }
  
  // Handle generic errors
  const statusCode = error.statusCode || 500;
  const message = statusCode === 500 ? 'Internal Server Error' : error.message;
  
  return {
    success: false,
    error: error.name || 'Error',
    message,
    details: isDevelopment ? {
      stack: error.stack,
      path: req.path,
      method: req.method,
    } : undefined,
    statusCode,
  };
}

/**
 * Main error handling middleware
 */
export const errorHandler = (
  error: any,
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const errorResponse = createErrorResponse(error, req);
  // Request bodies are never logged: they can carry passwords and SNMP secrets.
  if (errorResponse.statusCode >= 500) console.error(`Error ${req.method} ${req.path}:`, error?.stack ?? error?.message);
  
  res.status(errorResponse.statusCode).json(errorResponse);
};

/**
 * 404 Not Found handler
 */
export const notFoundHandler = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  const error = new AppError(
    `Route ${req.method} ${req.path} not found`,
    404
  );
  
  next(error);
};

/**
 * Async route handler wrapper to catch promise rejections
 */
export const asyncHandler = (fn: Function) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

/**
 * Validation error helper
 */
export const createValidationError = (message: string, details?: any) => {
  return new AppError(message, 400, details);
};

/**
 * Not found error helper
 */
export const createNotFoundError = (resource: string, id?: string) => {
  const message = id 
    ? `${resource} with ID '${id}' not found`
    : `${resource} not found`;
  return new AppError(message, 404);
};

/**
 * Conflict error helper
 */
export const createConflictError = (message: string, details?: any) => {
  return new AppError(message, 409, details);
};
