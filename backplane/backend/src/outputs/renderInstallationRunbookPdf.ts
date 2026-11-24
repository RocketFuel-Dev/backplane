import type { SiteOutputView } from '../../../shared/outputView';
import { renderHtmlPdf, type PdfBrowserProvider } from './renderHtmlPdf';
import { type InstallationIssue, type InstallationLayer, type InstallationRunbookResult } from './renderInstallationRunbook';
import { renderInstallationRunbook, type InstallationRunbookOptions } from './renderInstallationRunbook';

export interface InstallationRunbookPdfOptions extends InstallationRunbookOptions {
  browserProvider?: PdfBrowserProvider;
  timeoutMs?: number;
  rendered?: InstallationRunbookResult;
}
export interface InstallationPdfResult {
  buffer: Buffer;
  fileName: string;
  layers: InstallationLayer[];
  issues: InstallationIssue[];
}

export class InstallationRunbookPdfError extends Error {
  readonly code = 'GENERATION_FAILED';

  constructor() {
    super('Installation output generation failed');
    this.name = 'InstallationRunbookPdfError';
  }
}

export async function renderInstallationRunbookPdf(
  view: SiteOutputView,
  options: InstallationRunbookPdfOptions,
): Promise<InstallationPdfResult> {
  const rendered = options.rendered ?? renderInstallationRunbook(view, options);
  try {
    const buffer = await renderHtmlPdf(rendered.html, {
      ...(options.browserProvider ? { browserProvider: options.browserProvider } : {}),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    return {
      buffer,
      fileName: rendered.fileName.replace(/\.html$/, '.pdf'),
      layers: rendered.layers,
      issues: rendered.issues,
    };
  } catch {
    throw new InstallationRunbookPdfError();
  }
}