import { HttpStatus, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import puppeteer, { type Browser, type PaperFormat } from 'puppeteer-core';
import * as QRCode from 'qrcode';
import { ErrorCode, type PdfPageFormatCode } from '@cincod/shared-types';
import type { EnvConfig } from '../../config/env.config';
import { DomainException } from '../../core/exceptions/domain.exception';
import { StorageService } from '../../core/storage/storage.service';

export interface RenderPdfOptions {
  format?: PdfPageFormatCode;
  landscape?: boolean;
  showPageNumbers?: boolean;
  footerText?: {
    line1?: string | null;
    line2?: string | null;
  } | null;
  margin?: {
    top?: string;
    right?: string;
    bottom?: string;
    left?: string;
  };
}

export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeHexColor(hex: string | null | undefined, fallback: string): string {
  if (!hex) return fallback;
  const trimmed = hex.trim();
  return /^#([0-9A-Fa-f]{6}|[0-9A-Fa-f]{8})$/.test(trimmed) ? trimmed : fallback;
}

@Injectable()
export class PdfRendererService implements OnModuleDestroy {
  private readonly logger = new Logger(PdfRendererService.name);
  private browser: Browser | null = null;
  private launchingPromise: Promise<Browser> | null = null;

  constructor(
    private readonly configService: ConfigService<EnvConfig, true>,
    private readonly storageService: StorageService,
  ) {}

  private resolveChromeExecutablePath(): string {
    const configured =
      this.configService.get('PDF_CHROME_PATH', { infer: true }) ||
      process.env.PUPPETEER_EXECUTABLE_PATH ||
      process.env.CHROME_PATH;

    if (configured && fs.existsSync(configured)) {
      return configured;
    }

    const candidates =
      process.platform === 'win32'
        ? [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : process.platform === 'darwin'
          ? [
              '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
              '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
              '/Applications/Chromium.app/Contents/MacOS/Chromium',
            ]
          : [
              '/usr/bin/chromium',
              '/usr/bin/chromium-browser',
              '/usr/bin/google-chrome',
              '/usr/bin/google-chrome-stable',
              '/snap/bin/chromium',
            ];

    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }

    throw new DomainException(
      ErrorCode.INTERNAL_SERVER_ERROR,
      'No se encontró un motor Chromium/Chrome/Edge disponible en el servidor para renderizar PDF. Configura PDF_CHROME_PATH.',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }

  private async getBrowser(): Promise<Browser> {
    if (this.browser && this.browser.connected) {
      return this.browser;
    }

    if (this.launchingPromise) {
      return this.launchingPromise;
    }

    const executablePath = this.resolveChromeExecutablePath();
    this.logger.log(`Iniciando motor headless PDF con binario: ${executablePath}`);

    this.launchingPromise = puppeteer
      .launch({
        executablePath,
        headless: true,
        args: [
          '--no-sandbox',
          '--disable-setuid-sandbox',
          '--disable-dev-shm-usage',
          '--disable-gpu',
          '--disable-extensions',
          '--font-render-hinting=none',
        ],
      })
      .then((launched) => {
        this.browser = launched;
        launched.on('disconnected', () => {
          this.browser = null;
        });
        return launched;
      })
      .finally(() => {
        this.launchingPromise = null;
      });

    return this.launchingPromise;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.browser) {
      try {
        await this.browser.close();
      } catch {
        // Ignorar errores al cerrar el navegador durante apagado
      }
      this.browser = null;
    }
  }

  private toPaperFormat(format?: PdfPageFormatCode): PaperFormat {
    switch (format) {
      case 'LEGAL':
        return 'Legal';
      case 'A4':
        return 'A4';
      case 'LETTER':
      default:
        return 'Letter';
    }
  }

  async renderHtmlToPdf(html: string, options: RenderPdfOptions = {}): Promise<Buffer> {
    const browser = await this.getBrowser();
    const page = await browser.newPage();

    try {
      // Bloquear tráfico externo involuntario: todos los recursos (escudo, firmas, QR) van embebidos inline
      await page.setRequestInterception(true);
      page.on('request', (req) => {
        const url = req.url();
        if (url.startsWith('data:') || url === 'about:blank') {
          void req.continue();
        } else {
          void req.abort();
        }
      });

      await page.setContent(html, {
        waitUntil: 'load',
        timeout: 30000,
      });
      await page.emulateMediaType('print');

      const showPageNums = Boolean(options.showPageNumbers);
      const footerLine1 = options.footerText?.line1?.trim() || '';
      const footerLine2 = options.footerText?.line2?.trim() || '';
      const hasFooterText = Boolean(footerLine1 || footerLine2);
      const showFooterBar = showPageNums || hasFooterText;
      const sidePad = options.margin?.left ?? (options.landscape ? '10mm' : '12mm');

      const footerTemplate = showFooterBar
        ? `<div style="width:100%;box-sizing:border-box;padding:0 ${sidePad} 0 ${sidePad};margin:0 0 -2mm 0;font-family:'Segoe UI',Arial,sans-serif;font-size:7.4px;color:#475569;line-height:1.3;">
            <div style="display:flex;align-items:flex-end;justify-content:space-between;gap:12px;border-top:0.6px solid #cbd5e1;padding-top:3px;width:100%;">
              <div style="flex:1;min-width:0;text-align:left;">
                ${footerLine1 ? `<div style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(footerLine1)}</div>` : ''}
                ${footerLine2 ? `<div style="color:#64748b;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(footerLine2)}</div>` : ''}
              </div>
              ${showPageNums ? `<div style="flex-shrink:0;text-align:right;white-space:nowrap;font-weight:600;color:#334155;">Página <span class="pageNumber"></span> de <span class="totalPages"></span></div>` : ''}
            </div>
          </div>`
        : undefined;

      const defaultBottomMargin = showFooterBar
        ? footerLine1 && footerLine2
          ? '15mm'
          : '13mm'
        : '11mm';

      const pdfBytes = await page.pdf({
        format: this.toPaperFormat(options.format),
        landscape: Boolean(options.landscape),
        printBackground: true,
        preferCSSPageSize: false,
        displayHeaderFooter: showFooterBar,
        headerTemplate: showFooterBar ? '<div></div>' : undefined,
        footerTemplate,
        margin: {
          top: options.margin?.top ?? (options.landscape ? '10mm' : '11mm'),
          right: options.margin?.right ?? sidePad,
          bottom: options.margin?.bottom ?? defaultBottomMargin,
          left: options.margin?.left ?? sidePad,
        },
      });

      const buffer = Buffer.from(pdfBytes);
      if (buffer.length < 16 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
        throw new DomainException(
          ErrorCode.INTERNAL_SERVER_ERROR,
          'El renderizador PDF produjo una salida binaria inválida.',
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      return buffer;
    } catch (err) {
      if (err instanceof DomainException) throw err;
      this.logger.error(
        `Error renderizando HTML a PDF: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new DomainException(
        ErrorCode.INTERNAL_SERVER_ERROR,
        'No fue posible renderizar el documento PDF en el motor documental.',
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    } finally {
      await page.close().catch(() => {});
    }
  }

  async generateQrSvg(content: string): Promise<string> {
    return QRCode.toString(content, {
      type: 'svg',
      margin: 1,
      width: 112,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    });
  }

  async loadStoredFileAsDataUri(
    file: { storageKey: string; detectedMime: string } | null | undefined,
  ): Promise<string | null> {
    if (!file) return null;
    if (!file.detectedMime.startsWith('image/')) return null;
    try {
      const buffer = await this.storageService.readTenantFile(file.storageKey);
      return `data:${file.detectedMime};base64,${buffer.toString('base64')}`;
    } catch {
      return null;
    }
  }
}
