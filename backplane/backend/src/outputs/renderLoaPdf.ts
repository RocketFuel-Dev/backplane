import type { SiteOutputView } from '../../../shared/outputView';
import { renderHtmlPdf, type PdfBrowserProvider } from './renderHtmlPdf';
import { renderLoa, type LoaOptions, type LoaResult } from './renderLoa';

export interface LoaPdfOptions extends LoaOptions {
  browserProvider?: PdfBrowserProvider;
  timeoutMs?: number;
  rendered?: LoaResult;
}

export interface LoaPdfResult {
  buffer: Buffer;
  fileName: string;
  issues: string[];
}

export class LoaPdfError extends Error {
  readonly code = 'GENERATION_FAILED';

  constructor() {
    super('LOA output generation failed');
    this.name = 'LoaPdfError';
  }
}

export async function renderLoaPdf(view: SiteOutputView, options: LoaPdfOptions): Promise<LoaPdfResult> {
  const rendered = options.rendered ?? renderLoa(view, options);
  try {
    const buffer = await renderHtmlPdf(rendered.html, {
      ...(options.browserProvider ? { browserProvider: options.browserProvider } : {}),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
    });
    return { buffer, fileName: rendered.fileName, issues: rendered.issues };
  } catch {
    throw new LoaPdfError();
  }
}
