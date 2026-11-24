import type { SiteOutputView } from '../../../shared/outputView';
import { renderHtmlPdf, type PdfBrowserProvider } from './renderHtmlPdf';
import {
  renderStagingRunbook,
  type StagingIssue,
  type StagingRunbookOptions,
  type StagingRunbookResult,
  type StagingSection,
} from './renderStagingRunbook';

export interface StagingRunbookPdfOptions extends StagingRunbookOptions {
  browserProvider?: PdfBrowserProvider;
  timeoutMs?: number;
  rendered?: StagingRunbookResult;
}

export interface StagingPdfResult {
  buffer: Buffer;
  fileName: string;
  sections: StagingSection[];
  issues: StagingIssue[];
}

export class StagingRunbookPdfError extends Error {
  readonly code = 'GENERATION_FAILED';

  constructor() {
    super('Staging output generation failed');
    this.name = 'StagingRunbookPdfError';
  }
}

export async function renderStagingRunbookPdf(
  view: SiteOutputView,
  options: StagingRunbookPdfOptions,
): Promise<StagingPdfResult> {
  const rendered = options.rendered ?? renderStagingRunbook(view, options);
  try {
    const buffer = await renderHtmlPdf(rendered.html, {
      ...(options.browserProvider ? { browserProvider: options.browserProvider } : {}),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    return {
      buffer,
      fileName: rendered.fileName.replace(/\.html$/, '.pdf'),
      sections: rendered.sections,
      issues: rendered.issues,
    };
  } catch {
    throw new StagingRunbookPdfError();
  }
}
