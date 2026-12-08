import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import * as Sentry from '@sentry/nestjs';
import { apiLocaleOf, translateError } from '../i18n/translate-error';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const status =
      exception instanceof HttpException
        ? exception.getStatus()
        : HttpStatus.INTERNAL_SERVER_ERROR;

    const message =
      exception instanceof HttpException
        ? exception.getResponse()
        : 'Ichki server xatosi';

    // 401/403/400 uchun faqat qisqa log, stack trace yo'q
    if (status >= 500) {
      this.logger.error(
        `${request.method} ${request.url} - ${status}`,
        exception instanceof Error ? exception.stack : '',
      );
      // Faqat kutilmagan server xatolari (5xx) Sentry'ga yuboriladi —
      // 4xx (validatsiya, ruxsat, biznes-mantiq rad etishlari kabi
      // kutilgan holatlar) Sentry'ni keraksiz shovqin bilan to'ldirmasligi
      // uchun bu yerga kiritilmagan.
      Sentry.captureException(exception);
    } else {
      const msg =
        typeof message === 'object' ? (message as any).message : message;
      this.logger.warn(
        `${request.method} ${request.url} - ${status} ${Array.isArray(msg) ? msg[0] : msg}`,
      );
    }

    // Mijoz xatoni turiga qarab ko'rsatishi uchun (masalan HOSPITAL_BLOCKED —
    // login sahifasida modal) `code` va `contact` uzatiladi.
    const extra =
      typeof message === 'object' && message !== null
        ? {
            ...(typeof (message as any).code === 'string' && {
              code: (message as any).code,
            }),
            ...((message as any).contact && {
              contact: (message as any).contact,
            }),
          }
        : {};
    // Mijoz tanlagan til (web/mobil `x-locale` yuboradi)
    const locale = apiLocaleOf(request.headers?.['x-locale']);
    const raw =
      typeof message === 'object' ? (message as any).message : message;
    const tr = (m: unknown) =>
      typeof m === 'string' ? translateError(m, locale) : m;
    response.status(status).json({
      success: false,
      statusCode: status,
      ...extra,
      message: Array.isArray(raw) ? raw.map(tr) : tr(raw),
      timestamp: new Date().toISOString(),
      path: request.url,
    });
  }
}
